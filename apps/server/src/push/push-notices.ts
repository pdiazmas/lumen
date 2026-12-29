import type { Locale, Notices } from '@lumen/contracts';
import { encrypt, joinSealed } from '@lumen/crypto';
import type { Identity, PushTarget } from '@lumen/identity';
import type { AwayMessage } from '@lumen/messaging';
import { Logger } from '@nestjs/common';
import { safeError } from '../security/logging';
import type { Push, PushSender } from './apns';

/** Una conversación seguida no hace sonar el móvil a cada mensaje. */
const MESSAGE_EVERY_MS = 60_000;

const TEXTS: Record<Locale, { message: string; notices: string }> = {
  es: {
    message: 'Tienes mensajes nuevos',
    notices: 'Tienes avisos nuevos',
  },
  ca: {
    message: 'Tens missatges nous',
    notices: 'Tens avisos nous',
  },
  en: {
    message: 'You have new messages',
    notices: 'You have new notifications',
  },
};

const hourInMadrid = new Intl.DateTimeFormat('es', {
  timeZone: 'Europe/Madrid',
  hour: 'numeric',
  hourCycle: 'h23',
});
/** «No molestar de 23:00 a 8:00», en hora peninsular: el servidor no sabe la del móvil. */
const isNight = (at: Date) => {
  const hour = Number(hourInMadrid.format(at));
  return hour >= 23 || hour < 8;
};

/** Liga lo cifrado a los avisos: el mismo que en `notice.rs` del núcleo. */
const SEAL_CONTEXT = 'lumen-notice';

/**
 * El sobre, tal como lo cifró quien escribe, cerrado otra vez para ese móvil: así Apple tampoco ve de
 * quién es. El servidor no puede leer el mensaje (D-299).
 */
function sealFor(previewKey: string, envelope: AwayMessage['envelope']): string {
  const { senderId: from, senderDeviceId: device, type, body } = envelope;
  const text = new TextEncoder().encode(JSON.stringify({ from, device, type, body }));
  const sealed = joinSealed(encrypt(Buffer.from(previewKey, 'base64'), text, SEAL_CONTEXT));
  return Buffer.from(sealed).toString('base64');
}

type PushIdentity = Pick<Identity, 'pushTokens' | 'notificationPrefs' | 'directory'>;

/**
 * Avisos con la app cerrada (NUC-16, TRV-04): dicen que hay algo, nunca qué ni de quién. Eso solo lo
 * puede añadir el móvil, descifrándolo (D-299).
 */
export class PushNotices {
  private readonly logger = new Logger('Avisos push');
  private readonly lastMessage = new Map<string, number>();

  constructor(
    private readonly identity: PushIdentity,
    private readonly sender: PushSender,
    private readonly noticesOf: (target: PushTarget) => Promise<Notices>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Ha llegado un mensaje a un móvil que no está conectado. Nunca falla: el mensaje ya está. */
  async message({ sessionId, envelope }: AwayMessage): Promise<void> {
    try {
      const at = this.now();
      const recent = at.getTime() - (this.lastMessage.get(sessionId) ?? 0) < MESSAGE_EVERY_MS;
      const [target] = await this.identity.pushTokens.targets(sessionId);
      // Un buzón no suena: ha de tener la hora del último, o el móvil creería que ya lo enseñó.
      // Con nombre y texto, cada mensaje se enseña; seguidos, sin sonar.
      if (!target || (recent && target.kind !== 'mailbox' && !target.previewKey)) return;
      if (!recent) this.lastMessage.set(sessionId, at.getTime());
      const { topics, quietHours } = await this.identity.notificationPrefs.get(target.accountId);
      if (!topics.messages || (quietHours && isNight(at))) return;
      const named = target.previewKey
        ? { sealed: sealFor(target.previewKey, envelope), silent: recent }
        : {};
      await this.send(target, 'message', '/mensajes', named);
    } catch (error) {
      this.logger.warn({ error: safeError(error) }, 'No ha salido el aviso de un mensaje');
    }
  }

  /** Algo espera respuesta en los móviles de una cuenta: no puede esperar a la ronda. */
  async tellAccount(accountId: string): Promise<void> {
    const targets = await this.identity.pushTokens.targets();
    for (const target of targets.filter((t) => t.accountId === accountId)) await this.tell(target);
  }

  /** Un aviso por móvil si en el centro hay algo que no ha visto ni se le ha avisado. */
  async sweep(): Promise<void> {
    const recent = this.now().getTime() - MESSAGE_EVERY_MS;
    for (const [id, at] of this.lastMessage) if (at < recent) this.lastMessage.delete(id);
    let failure: unknown;
    for (const target of await this.identity.pushTokens.targets()) {
      try {
        await this.tell(target);
      } catch (error) {
        failure = error;
      }
    }
    // Que falle uno no deja sin aviso a los demás.
    if (failure) throw failure;
  }

  /** Avisa a un móvil si en el centro hay algo que no ha visto ni se le ha dicho. */
  async tell(target: PushTarget): Promise<void> {
    if (!(await this.identity.directory.isActive(target.accountId))) return;
    const [{ notices }, seenAt, { quietHours }] = await Promise.all([
      this.noticesOf(target),
      this.identity.notificationPrefs.seenAt(target.accountId),
      this.identity.notificationPrefs.get(target.accountId),
    ]);
    const since = Math.max(target.noticedAt.getTime(), seenAt?.getTime() ?? 0);
    const fresh = notices.filter((notice) => Date.parse(notice.at) > since);
    if (fresh.length === 0) return;
    // De noche solo suenan los de seguridad; los demás esperan a la mañana.
    const silent = quietHours && isNight(this.now());
    if (silent && !fresh.some(({ topic }) => topic === 'seguridad')) return;
    await this.send(target, 'notices', '/notificaciones');
    const newest = Math.max(...fresh.map((notice) => Date.parse(notice.at)));
    await this.identity.pushTokens.noticed(target.sessionId, new Date(newest));
  }

  private async send(
    target: PushTarget,
    kind: keyof (typeof TEXTS)[Locale],
    href: string,
    named: Pick<Push, 'sealed' | 'silent'> = {},
  ) {
    const body = TEXTS[target.language][kind];
    const push: Push = { title: 'LUMEN', body, href, group: kind, ...named };
    if ((await this.sender.send(target, push)) === 'gone')
      await this.identity.pushTokens.forget(target.sessionId);
  }
}
