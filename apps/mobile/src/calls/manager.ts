import type { CallAction, ModeKey } from '@lumen/contracts';
import { generateKey, initCrypto } from '@lumen/crypto';
import { toBase64 } from '@lumen/messaging/client';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { CallSignal, MessagingRuntime } from '@/messaging/runtime';
import type { CallRecord } from '@/messaging/store';
import { uuidTime } from '@/messaging/times';
import type { CallsApi } from './api';
import type { CallEngine, CallSession } from './engine';

/**
 * Lo que suena una llamada como mucho. Una invitación que llega más tarde (el móvil estaba sin
 * conexión) ya no suena, y si en ese tiempo nadie contesta ni cuelga, se da por perdida.
 */
export const RING_WINDOW_MS = 60_000;
/** Lo que se espera a solas en una llamada entre dos, por si la otra persona recupera la red. */
export const ALONE_MS = 20_000;

/** `connecting`: contestada, abriendo audio y vídeo. `waiting`: en un enlace, hasta que te admitan. */
export type CallPhase = 'ringing' | 'calling' | 'connecting' | 'waiting' | 'active';

export interface ActiveCall {
  /** Sala. Vacía el instante en que se está creando la de una llamada propia. */
  id: string;
  /** Contacto, grupo o, en una llamada por enlace, la propia sala. */
  peerId: string;
  mode: ModeKey;
  video: boolean;
  direction: 'incoming' | 'outgoing';
  /** Quien llama, en una llamada entrante; quien creó el enlace, al entrar por uno. */
  callerId?: string;
  phase: CallPhase;
  muted: boolean;
  cameraOn: boolean;
  /** Por el altavoz en vez de por el auricular. */
  speakerOn: boolean;
  /** Se ha cortado la red y se está volviendo a la sala. */
  reconnecting: boolean;
  /** Cuentas conectadas, sin contar la propia. */
  participants: string[];
  /** Quien ha entrado por el enlace y espera a que se le admita. */
  waiting: string[];
  /** Entre dos, la otra persona se ha quedado sin conexión: se la espera un momento. */
  peerLost: boolean;
  connectedAt?: string;
}

/** Cómo acabó una llamada que no llegó a hablarse, para decirlo en su pantalla. */
export type CallEnding =
  | 'declined'
  | 'busy'
  | 'unanswered'
  | 'lost'
  | 'failed'
  /** En un enlace: no se ha podido entrar o quien lo creó no ha dejado pasar. */
  | 'linkEnded'
  | 'turnedAway'
  /** Ya no se está en el grupo de la llamada. */
  | 'removed';

export interface CallState {
  call: ActiveCall | null;
  ending: CallEnding | null;
  /** Con quién era la que acaba de terminar, para poder volver a llamar. */
  last?: Pick<ActiveCall, 'peerId' | 'mode' | 'video'>;
}

interface CallDeps {
  runtime: MessagingRuntime;
  api: CallsApi;
  engine: CallEngine;
  now?: () => Date;
}

type Settled = 'muted' | 'cameraOn' | 'speakerOn';
type NewCall = Omit<
  ActiveCall,
  Settled | 'reconnecting' | 'peerLost' | 'participants' | 'waiting'
> &
  Partial<Pick<ActiveCall, Settled>>;

const isLink = (call: ActiveCall) => call.peerId === call.id;
/** Dos llamadas cruzadas nacen casi a la vez; pasado esto, es que ha vuelto a llamar. */
const CROSSED_MS = 5_000;
/** Cada cuánto se insiste a quien no ha recibido la clave nueva: el doble cada vez, hasta este tope. */
const KEY_RETRY_MS = 1_000;
const KEY_RETRY_MAX_MS = 16_000;

/**
 * Llamadas de voz y vídeo (MSG-17, MSG-18). Los avisos (invitar, rechazar, colgar) y la clave de los
 * medios viajan por el chat cifrado; el servidor de medios solo reenvía audio y vídeo cifrados.
 * Quien entra por un enlace no recibe la clave hasta que quien lo creó le admite.
 *
 * Abrir una llamada tarda, y mientras tanto se puede colgar, silenciar o recibir otra. Por eso cada
 * llamada lleva un número (`attempt`): lo que termina tarde comprueba si sigue siendo la suya y, si
 * no, cierra lo que haya abierto.
 */
export class CallManager {
  readonly store: StoreApi<CallState> = createStore<CallState>(() => ({
    call: null,
    ending: null,
  }));
  private attempt = 0;
  private session: CallSession | null = null;
  /** Claves de las llamadas propias y de las aceptadas, por sala. */
  private readonly keys = new Map<string, string>();
  private readonly admitted = new Set<string>();
  /** A quién se ha dejado fuera: no vuelve a pedir paso hasta que salga y entre otra vez. */
  private readonly turnedAway = new Set<string>();
  /** Miembros del grupo que han dicho que no a la llamada en curso. */
  private readonly refused = new Set<string>();
  /** Cuentas en la sala según el servidor de medios, aunque aún no se enseñen. */
  private present: string[] = [];
  /** Ya se ha hablado con alguien en esta llamada. */
  private met = false;
  private ringTimer: ReturnType<typeof setTimeout> | null = null;
  private aloneTimer: ReturnType<typeof setTimeout> | null = null;
  /** Los avisos se atienden en orden: un «colgar» no puede adelantar a su invitación. */
  private signals: Promise<void> = Promise.resolve();
  private readonly unsubscribe: () => void;
  /** Miembros del grupo de la llamada la última vez que se miró. */
  private members: string[] = [];

  constructor(private readonly deps: CallDeps) {
    const stops = [
      deps.runtime.onCallSignal((signal) => this.inOrder(() => this.onSignal(signal))),
      deps.runtime.subscribe(() => {
        if (this.members.length) this.inOrder(() => this.checkMembers());
      }),
    ];
    this.unsubscribe = () => stops.forEach((stop) => stop());
  }

  private inOrder(job: () => Promise<void>) {
    this.signals = this.signals.then(job).catch(() => undefined);
  }

  get engine(): CallEngine {
    return this.deps.engine;
  }

  get call(): ActiveCall | null {
    return this.store.getState().call;
  }

  /** Ya se ha leído cómo acabó la última llamada. */
  forgetEnding = () => this.store.setState({ ending: null });

  /** Al cerrar sesión: cuelga lo que haya y deja de atender avisos. */
  async dispose(): Promise<void> {
    this.unsubscribe();
    await this.hangUp();
  }

  /** Llama a un contacto o a un grupo: se invita a todos con la clave por el chat cifrado. */
  async start(peerId: string, mode: ModeKey, video: boolean): Promise<void> {
    if (this.call) throw new Error('Ya hay una llamada');
    const attempt = this.begin({
      id: '',
      peerId,
      mode,
      video,
      direction: 'outgoing',
      phase: 'calling',
    });
    let id = '';
    try {
      id = await this.createRoom();
      if (!this.isCurrent(attempt)) return;
      this.update({ id });
      await this.record({ outcome: 'unanswered' });
      await this.signal(peerId, 'invite');
      // Con un mensaje en camino, ya se puede haber colgado: entonces hay que decirlo después.
      if (!this.isCurrent(attempt)) return await this.withdraw(peerId, mode, id, video);
      await this.connect(attempt);
    } catch (error) {
      const mine = this.isCurrent(attempt);
      await this.finish({ ending: 'failed' }, attempt);
      // Si no se llega a conectar, el otro móvil no debe quedarse sonando.
      if (id) await this.withdraw(peerId, mode, id, video);
      if (mine) throw error;
      return;
    }
    this.stopRingingAfterWindow(attempt, () => this.hangUp('unanswered'));
  }

  /** Crea un enlace para unirse (MSG-18). Devuelve la sala. */
  async createLink(mode: ModeKey): Promise<string> {
    const id = await this.createRoom();
    await this.deps.runtime.saveCall({
      id,
      peerId: id,
      mode,
      video: true,
      direction: 'outgoing',
      outcome: 'link',
      startedAt: this.now(),
    });
    return id;
  }

  /**
   * Entra en una sala por su enlace, con la cámara apagada: con la clave si es propia; si no, espera
   * a que le admita quien lo creó (`hostId`), la única cuenta de la que se acepta la clave. Es propio
   * en cualquier móvil de quien lo creó.
   */
  async joinLink(callId: string, mode: ModeKey, hostId: string): Promise<void> {
    if (this.call?.id === callId) return;
    if (this.call) throw new Error('Ya hay una llamada');
    // La llamada consta desde el primer momento: se puede colgar aunque aún se esté entrando.
    const attempt = this.begin({
      id: callId,
      peerId: callId,
      mode,
      video: true,
      cameraOn: false,
      direction: 'incoming',
      phase: 'connecting',
      callerId: hostId,
    });
    try {
      const own = hostId === this.deps.runtime.accountId;
      if (own) {
        // Al volver se estrena otra y se vuelve a admitir a quien siguiera dentro: con la de antes ya
        // se le estaría hablando mientras la pantalla dice que espera (R6A-02).
        await initCrypto();
        this.keys.set(callId, toBase64(generateKey()));
      }
      // En un enlace ajeno solo vale la clave que dé quien lo creó: otra que hubiera de antes la
      // conoce quien la mandó, y se le estaría hablando sin saberlo (SEC2-05).
      if (!own) this.keys.delete(callId);
      if (!this.isCurrent(attempt)) return;
      this.update(own ? { direction: 'outgoing', phase: 'active' } : { phase: 'waiting' });
      await this.connect(attempt);
    } catch (error) {
      await this.finish({ ending: 'linkEnded' }, attempt);
      throw error;
    }
  }

  /** Contesta. Una videollamada también, solo con voz, con `camera: false`. */
  async accept({ camera }: { camera?: boolean } = {}): Promise<void> {
    const call = this.call;
    if (call?.phase !== 'ringing') return;
    if (camera !== undefined) this.update({ cameraOn: camera });
    const attempt = this.attempt;
    this.stopTimers();
    this.update({ phase: 'connecting' });
    void this.deps.runtime.tellAnswered({ ...call, callId: call.id }).catch(() => undefined);
    try {
      await this.connect(attempt);
    } catch (error) {
      if (!this.isCurrent(attempt)) return;
      await this.finish({ outcome: 'missed', ending: 'failed' });
      // Entre dos, quien llama no se queda esperando a alguien que no va a poder entrar.
      if (call.callerId === call.peerId) await this.tell(call.peerId, call, 'end');
      throw error;
    }
    if (!this.isCurrent(attempt)) return;
    await this.answered();
    this.watchAlone();
  }

  /** Desde aquí se cuenta lo que se habla. */
  private async answered() {
    const connectedAt = this.now();
    this.update({ phase: 'active', connectedAt });
    await this.record({ outcome: 'answered', connectedAt });
  }

  async decline(): Promise<void> {
    const call = this.call;
    if (call?.phase !== 'ringing' || !call.callerId) return;
    await this.finish({ outcome: 'declined' });
    await this.tell(call.callerId, call, 'decline');
  }

  /**
   * Colgar: primero se corta el micrófono y después se avisa, que puede tardar. Se avisa a la otra
   * persona o, si nadie había contestado o ya no queda nadie, a todo el grupo para que deje de sonar.
   */
  async hangUp(ending: CallEnding | null = null): Promise<void> {
    const call = this.call;
    if (!call) return;
    const alone = !this.present.length;
    await this.finish({ ending });
    if (!call.id || isLink(call)) return;
    if (call.phase === 'ringing') return;
    const group = !!(await this.deps.runtime.group(call.peerId));
    if (!group || (call.direction === 'outgoing' && alone)) {
      await this.tell(call.peerId, call, 'end');
    }
  }

  /** Da la clave a quien espera en una sala creada por enlace. */
  async admit(accountId: string): Promise<void> {
    const call = this.call;
    if (!call || !call.waiting.includes(accountId)) return;
    this.admitted.add(accountId);
    this.showParticipants();
    try {
      await this.deps.runtime.send(accountId, call.mode, this.body('key', call));
    } catch (error) {
      this.admitted.delete(accountId);
      this.showParticipants();
      throw error;
    }
  }

  /** No deja entrar a quien espera, y se lo dice. */
  async turnAway(accountId: string): Promise<void> {
    const call = this.call;
    if (!call || !call.waiting.includes(accountId)) return;
    this.turnedAway.add(accountId);
    this.showParticipants();
    try {
      await this.deps.runtime.send(accountId, call.mode, this.body('decline', call));
    } catch (error) {
      // No lo sabe: sigue esperando, y aquí se le tiene que seguir viendo.
      this.turnedAway.delete(accountId);
      this.showParticipants();
      throw error;
    }
  }

  /** La pantalla y el micrófono van juntos: si no se puede cambiar, se queda como estaba y se dice. */
  async toggleMute(): Promise<void> {
    const call = this.call;
    if (!call) return;
    const attempt = this.attempt;
    await this.session?.setMicrophone(call.muted);
    if (this.isCurrent(attempt)) this.update({ muted: !call.muted });
  }

  async toggleCamera(): Promise<void> {
    const call = this.call;
    if (!call) return;
    const attempt = this.attempt;
    await this.session?.setCamera(!call.cameraOn);
    if (this.isCurrent(attempt)) this.update({ cameraOn: !call.cameraOn });
  }

  async toggleSpeaker(): Promise<void> {
    const call = this.call;
    if (!call || !this.session) return;
    const attempt = this.attempt;
    await this.session.setSpeaker(!call.speakerOn);
    if (this.isCurrent(attempt)) this.update({ speakerOn: !call.speakerOn });
  }

  /** Se ha bloqueado a esta persona: si se está hablando con ella, se corta. */
  async dropWith(accountId: string): Promise<void> {
    const call = this.call;
    if (!call) return;
    if (call.peerId === accountId || (isLink(call) && call.callerId === accountId)) {
      if (call.phase === 'ringing') await this.decline();
      else await this.hangUp();
    } else if (isLink(call) && this.present.includes(accountId)) {
      await this.expel(call, accountId);
    }
  }

  /** Le saca de una sala propia y estrena clave para los que siguen. */
  private async expel(call: ActiveCall, accountId: string) {
    const hadKey = this.admitted.delete(accountId);
    this.turnedAway.add(accountId);
    this.showParticipants();
    await this.tell(accountId, call, 'decline');
    if (hadKey) await this.renewKey(call);
  }

  switchCamera = async (): Promise<void> => this.session?.switchCamera();

  private async onSignal(signal: CallSignal) {
    const { senderId, peerId, content } = signal;
    if (senderId === this.deps.runtime.accountId) return this.onOwnSignal(content);
    if (content.action === 'invite') return this.onInvite(signal);
    const call = this.call;
    if (!call || call.id !== content.callId) return;
    switch (content.action) {
      case 'key':
        // En un enlace solo vale la de quien lo creó: con la de otra persona se le estaría hablando
        // a ella. En un grupo, la de cualquier miembro, que ya tenía la anterior.
        if (!content.key || !(await this.mayRekey(call, senderId, peerId))) return;
        if (this.call?.id !== call.id) return;
        this.keys.set(call.id, content.key);
        await this.session?.setKey(content.key);
        // Ya dentro es una clave nueva: alguien se ha ido o quien creó el enlace ha vuelto a entrar.
        if (this.call?.phase === 'waiting') {
          this.update({ phase: 'active', connectedAt: this.now() });
          await this.session?.setMicrophone(!this.call.muted);
        }
        return this.showParticipants();
      case 'decline':
      case 'busy':
        return this.onRefused(call, senderId, content.action);
      case 'end':
        // Mientras suena solo puede retirarla quien llama; después, la otra persona.
        if (call.phase === 'ringing') {
          if (senderId === call.callerId) await this.finish({ outcome: 'missed' });
        } else if (call.peerId === senderId && peerId === senderId) {
          await this.finish({ ending: call.phase === 'calling' ? 'lost' : null });
        } else if (senderId === call.callerId && !this.present.length) {
          // Grupo: quien llamaba colgó justo cuando se contestaba y no hay nadie más dentro.
          await this.finish({ outcome: 'missed', ending: 'lost' });
        }
    }
  }

  /** Otro móvil propio ha contestado, ha dicho que no o está hablando: este deja de sonar (R3B-10). */
  private async onOwnSignal({ action, callId }: CallSignal['content']) {
    const call = this.call;
    if (call?.phase !== 'ringing' || call.id !== callId) return;
    if (action === 'answered') await this.finish({ outcome: 'answered' });
    else if (action === 'decline') await this.finish({ outcome: 'declined' });
    else if (action === 'busy') await this.finish({ outcome: 'missed' });
  }

  /** Alguien no puede o no quiere. En un grupo, la llamada acaba cuando lo han dicho todos. */
  private async onRefused(call: ActiveCall, senderId: string, action: 'decline' | 'busy') {
    if (isLink(call)) {
      // También a quien ya estaba dentro: «No admitir» le saca.
      if (senderId === call.callerId) await this.finish({ ending: 'turnedAway' });
      return;
    }
    if (call.direction !== 'outgoing' || call.phase !== 'calling') return;
    const group = await this.deps.runtime.group(call.peerId);
    if (group) {
      this.refused.add(senderId);
      const others = group.members.filter((m) => m.accountId !== this.deps.runtime.accountId);
      if (!others.every((m) => this.refused.has(m.accountId))) return;
    } else if (call.peerId !== senderId) return;
    await this.finish(
      action === 'decline'
        ? { outcome: 'declined', ending: 'declined' }
        : { outcome: 'unanswered', ending: 'busy' },
    );
  }

  private async onInvite({ senderId, peerId, content }: CallSignal) {
    const { callId, video, key, mode, sentAt } = content;
    if (!key) return;
    // El id de una sala ya conocida no se puede reutilizar para cambiarle la clave (SEC-09), salvo
    // que se esté llamando a ese grupo y le contesten con la llamada que tienen en marcha.
    const rejoining =
      this.call?.phase === 'calling' && this.call.peerId === peerId && peerId !== senderId;
    const seen =
      this.keys.has(callId) || (await this.deps.runtime.calls()).some((c) => c.id === callId);
    if (seen && !rejoining) return;
    const base = { id: callId, peerId, video, mode, direction: 'incoming' as const };
    const stale = Date.parse(this.now()) - Date.parse(sentAt) > RING_WINDOW_MS;
    // La llamada de un desconocido no suena, tampoco si llega por un grupo en el que te ha metido:
    // queda como perdida en Llamadas, igual que su primer mensaje queda en Solicitudes. Tampoco se
    // le dice «ocupado», que contaría que hay otra llamada en marcha (SEG-46).
    // Si no se puede comprobar (sin red), cuenta como desconocida.
    const known = await this.deps.runtime.knows(peerId, mode).catch(() => false);
    const call = this.call;
    const sameTalk = known && !stale && call?.peerId === peerId;
    const samePerson = sameTalk && peerId === senderId;
    // Los dos se están llamando a la vez: en los dos móviles gana la misma sala, y la otra se deja.
    const crossed = sameTalk && call?.phase === 'calling';
    // En un grupo, a los demás les suenan las dos: se quedan con la misma.
    const other = sameTalk && !samePerson && call?.phase === 'ringing';
    // Entre dos, si la suya es de hace rato ya no la espera el otro: gana la más nueva (R9A-04).
    const gap = samePerson && call.id ? uuidTime(callId) - uuidTime(call.id) : 0;
    const keepsMine = Math.abs(gap) > CROSSED_MS ? gap < 0 : !!call?.id && call.id < callId;
    if ((crossed || other) && keepsMine) {
      if (crossed && samePerson) this.quietOwn(content);
      return;
    }
    // Llama a un grupo que ya está hablando (se le cortó, o no lo oyó): se le abre esa llamada,
    // también si aquí se había quedado uno solo.
    if (sameTalk && !samePerson && call?.phase === 'active') {
      if (this.speaksForAll(senderId)) void this.tell(peerId, call, 'invite');
      return;
    }
    // Se le cortó la llamada que teníamos y vuelve a llamar: la nueva sustituye a la vieja.
    const redial =
      samePerson &&
      (call.phase === 'ringing' ||
        (call.phase === 'active' &&
          (!this.present.includes(senderId) || uuidTime(callId) - uuidTime(call.id) > CROSSED_MS)));
    if (crossed || other || redial) await this.finish();
    else if (call || stale || !known) {
      // La otra mitad de una llamada cruzada que ya se está hablando no es una perdida.
      if (samePerson) return this.quietOwn(content);
      await this.deps.runtime.saveCall({ ...base, outcome: 'missed', startedAt: this.now() });
      if (call && known && peerId === senderId) void this.tell(senderId, base, 'busy');
      return;
    }
    this.keys.set(callId, key);
    // Al pasar a la sala de la otra persona se conserva lo que ya se había elegido.
    const chosen = crossed ? { cameraOn: call.cameraOn, muted: call.muted } : {};
    const attempt = this.begin({ ...base, ...chosen, callerId: senderId, phase: 'ringing' });
    await this.record({ outcome: 'missed' });
    if (crossed) {
      if (!samePerson && call.id) void this.tell(peerId, call, 'end');
      void this.accept().catch(() => undefined);
      return;
    }
    this.stopRingingAfterWindow(attempt, () => this.finish({ outcome: 'missed' }));
  }

  /** En los otros móviles de la cuenta, la sala que se deja no tiene que seguir sonando. */
  private quietOwn({ callId, video, mode }: CallSignal['content']) {
    void this.deps.runtime.tellAnswered({ callId, video, mode }).catch(() => undefined);
  }

  /** Si la llamada sigue sin contestar al acabar la ventana, deja de sonar aunque no llegue el aviso. */
  private stopRingingAfterWindow(attempt: number, stop: () => Promise<void>) {
    if (!this.isCurrent(attempt)) return;
    this.ringTimer = setTimeout(() => {
      const unanswered = this.call?.phase === 'ringing' || this.call?.phase === 'calling';
      if (this.isCurrent(attempt) && unanswered) void stop().catch(() => undefined);
    }, RING_WINDOW_MS);
  }

  /**
   * Entre dos, si no queda nadie al otro lado (se quedó sin red o su aviso de colgar se perdió), la
   * llamada se cuelga sola pasado un momento. En un enlace, o en un grupo al que se ha llamado, se
   * puede esperar a solas; si se contestó a un grupo y ya no quedaba nadie, no.
   */
  private watchAlone() {
    if (this.aloneTimer) clearTimeout(this.aloneTimer);
    this.aloneTimer = null;
    const call = this.call;
    const alone = call?.phase === 'active' && !this.present.length && !isLink(call);
    this.update({ peerLost: alone && this.met });
    if (!alone) return;
    const attempt = this.attempt;
    this.aloneTimer = setTimeout(() => {
      void this.hangUpIfAlone(attempt, call).catch(() => undefined);
    }, ALONE_MS);
  }

  private async hangUpIfAlone(attempt: number, { peerId, direction }: ActiveCall) {
    const mayWait = direction === 'outgoing' || this.met;
    if (mayWait && (await this.deps.runtime.group(peerId))) return;
    if (this.isCurrent(attempt) && !this.present.length) await this.hangUp('lost');
  }

  private async createRoom(): Promise<string> {
    const id = await this.deps.api.create();
    await initCrypto();
    this.keys.set(id, toBase64(generateKey()));
    return id;
  }

  private begin(call: NewCall): number {
    this.admitted.clear();
    this.turnedAway.clear();
    this.refused.clear();
    this.present = [];
    this.met = false;
    this.members = [];
    this.attempt += 1;
    this.store.setState({
      call: {
        cameraOn: call.video,
        speakerOn: call.video,
        muted: false,
        reconnecting: false,
        peerLost: false,
        ...call,
        participants: [],
        waiting: [],
      },
      ending: null,
    });
    this.inOrder(() => this.checkMembers());
    return this.attempt;
  }

  private isCurrent = (attempt: number) => this.attempt === attempt && !!this.call;

  private async connect(attempt: number): Promise<void> {
    const call = this.call!;
    const { url, token } = await this.deps.api.join(call.id);
    if (!this.isCurrent(attempt)) return;
    const wants = () => ({
      // Mientras se espera a que te admitan, el micrófono no se abre.
      microphone: this.isCurrent(attempt) && !this.call!.muted && this.call!.phase !== 'waiting',
      camera: this.isCurrent(attempt) && this.call!.cameraOn,
    });
    // El motor puede dar la sala por cerrada antes de decir que no ha podido conectar: manda ese error.
    let open = false;
    const session = await this.deps.engine.connect({
      url,
      token,
      video: call.video,
      key: this.keys.get(call.id),
      wants,
      onParticipants: (ids) => {
        if (this.isCurrent(attempt)) void this.onParticipants(ids).catch(() => undefined);
      },
      onReconnecting: (reconnecting) => {
        if (this.isCurrent(attempt)) this.update({ reconnecting });
      },
      onDisconnected: () => {
        if (open) void this.finish({ ending: 'lost' }, attempt).catch(() => undefined);
      },
    });
    // Se ha colgado mientras conectaba: la sala recién abierta se cierra, con su micrófono.
    if (!this.isCurrent(attempt)) return session.leave();
    open = true;
    this.session = session;
    // Lo que se haya tocado mientras se abrían el micrófono y la cámara.
    const key = this.keys.get(call.id);
    if (key) await session.setKey(key); // puede haber llegado mientras se pedía el micrófono
    await session.setMicrophone(wants().microphone);
    await session.setCamera(wants().camera).catch(() => {
      if (this.isCurrent(attempt)) this.update({ cameraOn: false });
    });
  }

  private async onParticipants(ids: string[]) {
    const call = this.call!;
    // Quien ya fue admitido y se va pierde la clave: si vuelve, se le admite otra vez.
    let left = false;
    for (const id of this.present.filter((p) => !ids.includes(p))) {
      left = this.admitted.delete(id) || left;
      this.turnedAway.delete(id);
    }
    this.present = ids;
    this.met ||= ids.length > 0;
    this.showParticipants();
    if (left) await this.renewKey(call);
    if (call.phase === 'calling' && ids.length > 0) {
      this.stopTimers();
      await this.answered();
    }
    this.watchAlone();
  }

  /** Quien se ha ido se queda con la clave: los que siguen dentro estrenan otra. */
  private async renewKey(call: ActiveCall) {
    const key = toBase64(generateKey());
    this.keys.set(call.id, key);
    await this.session?.setKey(key);
    const others = isLink(call) ? [...this.admitted] : [call.peerId];
    await Promise.all(others.map((id) => this.shareKey(call, id, key)));
  }

  /**
   * Reparte la clave nueva y, a quien siga dentro y no le haya llegado, se le insiste sin frenar lo
   * demás: sin ella no oye ni se le oye, y nadie se entera (R6A-06).
   */
  private async shareKey(
    call: ActiveCall,
    peerId: string,
    key: string,
    only?: string[],
    wait = KEY_RETRY_MS,
  ): Promise<void> {
    if (this.call?.id !== call.id || this.keys.get(call.id) !== key) return;
    const left = await this.deps.runtime.shareCallKey(
      peerId,
      call.mode,
      this.body('key', call),
      only,
    );
    const missing = left.filter((id) => this.present.includes(id));
    if (!missing.length) return;
    setTimeout(() => {
      const next = Math.min(wait * 2, KEY_RETRY_MAX_MS);
      void this.shareKey(call, peerId, key, missing, next).catch(() => undefined);
    }, wait);
  }

  /** ¿Puede esta cuenta cambiar la clave de la llamada? */
  private async mayRekey(call: ActiveCall, senderId: string, peerId: string): Promise<boolean> {
    if (isLink(call)) return senderId === call.callerId;
    return peerId === call.peerId && !!(await this.deps.runtime.group(peerId));
  }

  /**
   * En una llamada de grupo, a quien sacan del grupo le sacan también de la llamada: su móvil cuelga
   * y los demás cambian la clave. La cambia uno solo, el de la cuenta menor de los que hablan.
   */
  private async checkMembers() {
    const call = this.call;
    if (!call || isLink(call)) return;
    const group = await this.deps.runtime.group(call.peerId);
    if (!group || this.call?.id !== call.id) return;
    const me = this.deps.runtime.accountId;
    const members = group.members.map((m) => m.accountId);
    if (group.left || !members.includes(me)) return this.hangUp('removed');
    const gone = this.members.some((id) => !members.includes(id));
    this.members = members;
    if (!gone) return;
    this.showParticipants();
    if (this.call.phase === 'active' && this.speaksForAll()) await this.renewKey(this.call);
  }

  /** De los que hablan en un grupo, lo común lo hace uno solo: el de la cuenta menor. */
  private speaksForAll(except?: string): boolean {
    const others = this.present.filter((id) => id !== except && this.members.includes(id));
    return others.every((id) => this.deps.runtime.accountId < id);
  }

  /** Quien creó el enlace ve a quién espera; quien espera no ve quién hay dentro. */
  private showParticipants() {
    const call = this.call;
    if (!call) return;
    const hosting = isLink(call) && call.direction === 'outgoing';
    this.update({
      participants:
        call.phase === 'waiting'
          ? []
          : this.present.filter((id) =>
              hosting ? this.admitted.has(id) : !this.members.length || this.members.includes(id),
            ),
      waiting: hosting
        ? this.present.filter((id) => !this.admitted.has(id) && !this.turnedAway.has(id))
        : [],
    });
  }

  private stopTimers() {
    for (const timer of [this.ringTimer, this.aloneTimer]) if (timer) clearTimeout(timer);
    this.ringTimer = null;
    this.aloneTimer = null;
  }

  private async finish(
    {
      outcome,
      ending = null,
    }: { outcome?: CallRecord['outcome']; ending?: CallEnding | null } = {},
    attempt = this.attempt,
  ) {
    const call = this.call;
    if (!call || attempt !== this.attempt) return;
    const session = this.session;
    this.session = null;
    this.stopTimers();
    // Quien sale de un enlace ajeno vuelve a esperar sin clave.
    if (isLink(call) && call.direction === 'incoming') this.keys.delete(call.id);
    this.members = [];
    const { peerId, mode, video } = call;
    this.store.setState({ call: null, ending, last: { peerId, mode, video } });
    // Sin esperar: con mala red, salir de la sala tarda y no debe retener el aviso siguiente.
    void session?.leave().catch(() => undefined);
    await this.record({ ...(outcome ? { outcome } : {}), endedAt: this.now() }, call);
  }

  private async record(change: Partial<CallRecord>, call = this.call) {
    if (!call?.id || isLink(call)) return;
    const existing = (await this.deps.runtime.calls()).find((c) => c.id === call.id);
    await this.deps.runtime.saveCall({
      id: call.id,
      peerId: call.peerId,
      mode: call.mode,
      video: call.video,
      direction: call.direction,
      outcome: 'unanswered',
      startedAt: this.now(),
      ...existing,
      ...change,
    });
  }

  /** Aviso a toda la conversación (el contacto o cada miembro del grupo). */
  private signal(peerId: string, action: CallAction) {
    const call = this.call!;
    return this.deps.runtime.send(peerId, call.mode, this.body(action, call));
  }

  /** Un aviso que no puede frenar nada: si no sale, el otro móvil se entera por la sala o el plazo. */
  private tell(
    peerId: string,
    call: Pick<ActiveCall, 'id' | 'mode' | 'video'>,
    action: CallAction,
  ): Promise<void> {
    return this.deps.runtime
      .send(peerId, call.mode, this.body(action, call))
      .catch(() => undefined);
  }

  private withdraw = (peerId: string, mode: ModeKey, id: string, video: boolean) =>
    this.tell(peerId, { id, mode, video }, 'end');

  private body(action: CallAction, { id, video }: Pick<ActiveCall, 'id' | 'video'>) {
    const key = action === 'invite' || action === 'key' ? this.keys.get(id) : undefined;
    return { kind: 'call' as const, callId: id, action, video, ...(key ? { key } : {}) };
  }

  private update(patch: Partial<ActiveCall>) {
    const call = this.call;
    if (call) this.store.setState({ call: { ...call, ...patch } });
  }

  private now() {
    return (this.deps.now ?? (() => new Date()))().toISOString();
  }
}
