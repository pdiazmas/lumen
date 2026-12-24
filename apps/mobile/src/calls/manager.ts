import type { CallAction, ModeKey } from '@lumen/contracts';
import { generateKey, initCrypto } from '@lumen/crypto';
import { toBase64 } from '@lumen/messaging/client';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { CallSignal, MessagingRuntime } from '@/messaging/runtime';
import type { CallRecord } from '@/messaging/store';
import type { CallsApi } from './api';
import type { CallEngine, CallSession } from './engine';

/**
 * Lo que suena una llamada como mucho. Una invitación que llega más tarde (el móvil estaba sin
 * conexión) ya no suena, y si en ese tiempo nadie contesta ni cuelga, se da por perdida.
 */
export const RING_WINDOW_MS = 60_000;

export type CallPhase = 'ringing' | 'calling' | 'waiting' | 'active';

export interface ActiveCall {
  id: string;
  /** Contacto, grupo o, en una llamada por enlace, la propia sala. */
  peerId: string;
  mode: ModeKey;
  video: boolean;
  direction: 'incoming' | 'outgoing';
  /** Quien llama, en una llamada entrante. */
  callerId?: string;
  phase: CallPhase;
  muted: boolean;
  cameraOn: boolean;
  /** Cuentas conectadas, sin contar la propia. */
  participants: string[];
  /** Quien ha entrado por el enlace y espera a que se le admita. */
  waiting: string[];
  connectedAt?: string;
}

export interface CallState {
  call: ActiveCall | null;
}

interface CallDeps {
  runtime: MessagingRuntime;
  api: CallsApi;
  engine: CallEngine;
  now?: () => Date;
}

/**
 * Llamadas de voz y vídeo (MSG-17, MSG-18). Los avisos (invitar, rechazar, colgar) y la clave de los
 * medios viajan por el chat cifrado; el servidor de medios solo reenvía audio y vídeo cifrados.
 * Quien entra por un enlace no recibe la clave hasta que quien lo creó le admite.
 */
export class CallManager {
  readonly store: StoreApi<CallState> = createStore<CallState>(() => ({ call: null }));
  private session: CallSession | null = null;
  /** Claves de las llamadas propias y de las aceptadas, por sala. */
  private readonly keys = new Map<string, string>();
  private readonly admitted = new Set<string>();
  private ringTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: CallDeps) {
    deps.runtime.onCallSignal((signal) => void this.onSignal(signal).catch(() => undefined));
  }

  get engine(): CallEngine {
    return this.deps.engine;
  }

  get call(): ActiveCall | null {
    return this.store.getState().call;
  }

  /** Llama a un contacto o a un grupo: se invita a todos con la clave por el chat cifrado. */
  async start(peerId: string, mode: ModeKey, video: boolean): Promise<void> {
    if (this.call) throw new Error('Ya hay una llamada');
    const id = await this.createRoom();
    this.begin({ id, peerId, mode, video, direction: 'outgoing', phase: 'calling' });
    await this.record({ outcome: 'unanswered' });
    try {
      await this.signal(peerId, 'invite');
      await this.connect();
    } catch (error) {
      // Si no se llega a conectar, el otro móvil no debe quedarse sonando. El aviso sale aunque el
      // motor ya haya cerrado la llamada por su cuenta al fallar.
      await this.deps.runtime
        .send(peerId, mode, this.body('end', id, video))
        .catch(() => undefined);
      await this.finish();
      throw error;
    }
    this.stopRingingAfterWindow(id, () => this.hangUp());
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

  /** Entra en una sala por su enlace: con la clave si es propia; si no, espera a que le admitan. */
  async joinLink(callId: string, mode: ModeKey): Promise<void> {
    if (this.call?.id === callId) return;
    if (this.call) throw new Error('Ya hay una llamada');
    const own = this.keys.has(callId);
    this.begin({
      id: callId,
      peerId: callId,
      mode,
      video: true,
      direction: own ? 'outgoing' : 'incoming',
      phase: own ? 'active' : 'waiting',
    });
    await this.connect();
  }

  async accept(): Promise<void> {
    const call = this.call;
    if (call?.phase !== 'ringing') return;
    this.update({ phase: 'active', connectedAt: this.now() });
    await this.record({ outcome: 'answered' });
    await this.connect();
  }

  async decline(): Promise<void> {
    const call = this.call;
    if (call?.phase !== 'ringing' || !call.callerId) return;
    await this.signalTo(call.callerId, 'decline');
    await this.finish('declined');
  }

  /** Colgar. En una llamada entre dos, se avisa al otro para que deje de sonar o se corte. */
  async hangUp(): Promise<void> {
    const call = this.call;
    if (!call) return;
    if (call.direction === 'outgoing' && !(await this.isGroupOrLink(call))) {
      await this.signal(call.peerId, 'end').catch(() => undefined);
    }
    await this.finish();
  }

  /** Da la clave a quien espera en una sala creada por enlace. */
  async admit(accountId: string): Promise<void> {
    const call = this.call;
    if (!call || !call.waiting.includes(accountId)) return;
    this.admitted.add(accountId);
    this.update({ waiting: call.waiting.filter((id) => id !== accountId) });
    await this.signalTo(accountId, 'key');
  }

  async toggleMute(): Promise<void> {
    const call = this.call;
    if (!call) return;
    await this.session?.setMicrophone(call.muted);
    this.update({ muted: !call.muted });
  }

  async toggleCamera(): Promise<void> {
    const call = this.call;
    if (!call) return;
    await this.session?.setCamera(!call.cameraOn);
    this.update({ cameraOn: !call.cameraOn });
  }

  switchCamera = async (): Promise<void> => this.session?.switchCamera();

  private async onSignal({ senderId, peerId, content }: CallSignal) {
    const call = this.call;
    const current = call?.id === content.callId ? call : null;
    switch (content.action) {
      case 'invite':
        return this.onInvite(senderId, peerId, content);
      case 'key':
        if (current?.phase !== 'waiting' || !content.key) return;
        this.keys.set(current.id, content.key);
        await this.session?.setKey(content.key);
        return this.update({ phase: 'active', connectedAt: this.now() });
      case 'decline':
      case 'busy':
        if (current?.direction === 'outgoing' && current.peerId === senderId) {
          return this.finish(content.action === 'decline' ? 'declined' : 'unanswered');
        }
        return;
      case 'end':
        if (!current) return;
        if (current.phase === 'ringing') return this.finish('missed');
        if (current.peerId === senderId) return this.finish();
    }
  }

  private async onInvite(senderId: string, peerId: string, invite: CallSignal['content']) {
    const { callId, video, key, mode, sentAt } = invite;
    if (!key) return;
    const base = { id: callId, peerId, video, direction: 'incoming' as const };
    const stale = Date.parse(this.now()) - Date.parse(sentAt) > RING_WINDOW_MS;
    // La llamada de un desconocido no suena: queda como perdida en Llamadas, igual que su primer
    // mensaje queda en Solicitudes. Tampoco se le dice «ocupado», que contaría que hay otra
    // llamada en marcha (SEG-46).
    const known = peerId !== senderId || (await this.deps.runtime.knows(senderId, mode));
    if (this.call || stale || !known) {
      if (this.call && known && peerId === senderId) {
        await this.signalTo(senderId, 'busy', callId, video);
      }
      await this.deps.runtime.saveCall({
        ...base,
        mode,
        outcome: 'missed',
        startedAt: this.now(),
      });
      return;
    }
    this.keys.set(callId, key);
    this.begin({ ...base, mode, callerId: senderId, phase: 'ringing' });
    await this.record({ outcome: 'missed' });
    this.stopRingingAfterWindow(callId, () => this.finish('missed'));
  }

  /** Si la llamada sigue sin contestar al acabar la ventana, deja de sonar aunque no llegue el aviso. */
  private stopRingingAfterWindow(callId: string, stop: () => Promise<void>) {
    this.ringTimer = setTimeout(() => {
      const call = this.call;
      const unanswered = call?.phase === 'ringing' || call?.phase === 'calling';
      if (call?.id === callId && unanswered) void stop().catch(() => undefined);
    }, RING_WINDOW_MS);
  }

  private async createRoom(): Promise<string> {
    const id = await this.deps.api.create();
    await initCrypto();
    this.keys.set(id, toBase64(generateKey()));
    return id;
  }

  private begin(call: Omit<ActiveCall, 'muted' | 'cameraOn' | 'participants' | 'waiting'>) {
    this.admitted.clear();
    this.store.setState({
      call: { ...call, muted: false, cameraOn: call.video, participants: [], waiting: [] },
    });
  }

  private async connect() {
    const call = this.call!;
    const { url, token } = await this.deps.api.join(call.id);
    this.session = await this.deps.engine.connect({
      url,
      token,
      key: this.keys.get(call.id),
      video: call.video,
      onParticipants: (ids) => void this.onParticipants(call.id, ids).catch(() => undefined),
      onDisconnected: () => void this.finish().catch(() => undefined),
    });
  }

  private async onParticipants(callId: string, ids: string[]) {
    const call = this.call;
    if (call?.id !== callId) return;
    const hostOfLink = call.peerId === call.id && call.direction === 'outgoing';
    const waiting = hostOfLink ? ids.filter((id) => !this.admitted.has(id)) : [];
    const answered = call.phase === 'calling' && ids.length > 0;
    const everyoneLeft = call.participants.length > 0 && ids.length === 0;
    this.update({
      participants: ids,
      waiting,
      ...(answered ? { phase: 'active' as const, connectedAt: this.now() } : {}),
    });
    if (answered) await this.record({ outcome: 'answered' });
    if (everyoneLeft && !(await this.isGroupOrLink(call))) await this.finish();
  }

  private async finish(outcome?: CallRecord['outcome']) {
    const call = this.call;
    if (!call) return;
    this.store.setState({ call: null });
    if (this.ringTimer) clearTimeout(this.ringTimer);
    this.ringTimer = null;
    const session = this.session;
    this.session = null;
    await session?.leave();
    await this.record({ ...(outcome ? { outcome } : {}), endedAt: this.now() }, call);
  }

  private async record(change: Partial<CallRecord>, call = this.call) {
    if (!call || call.peerId === call.id) return;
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
    return this.deps.runtime.send(peerId, call.mode, this.body(action, call.id, call.video));
  }

  /** Aviso a una sola cuenta. */
  private signalTo(accountId: string, action: CallAction, callId?: string, video?: boolean) {
    const call = this.call;
    const id = callId ?? call!.id;
    return this.deps.runtime.send(
      accountId,
      call?.mode ?? 'social',
      this.body(action, id, video ?? call!.video),
    );
  }

  private body(action: CallAction, callId: string, video: boolean) {
    const key = action === 'invite' || action === 'key' ? this.keys.get(callId) : undefined;
    return { kind: 'call' as const, callId, action, video, ...(key ? { key } : {}) };
  }

  private async isGroupOrLink(call: ActiveCall) {
    return call.peerId === call.id || !!(await this.deps.runtime.group(call.peerId));
  }

  private update(patch: Partial<ActiveCall>) {
    const call = this.call;
    if (call) this.store.setState({ call: { ...call, ...patch } });
  }

  private now() {
    return (this.deps.now ?? (() => new Date()))().toISOString();
  }
}
