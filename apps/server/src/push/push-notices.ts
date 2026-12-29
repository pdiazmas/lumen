import type { Locale, Notices } from '@lumen/contracts';
import type { Identity, PushTarget } from '@lumen/identity';
import { Logger } from '@nestjs/common';
import { safeError } from '../security/logging';
import type { Push, PushSender } from './apns';

/** Una conversación seguida no hace sonar el móvil a cada mensaje. */
const MESSAGE_EVERY_MS = 60_000;

const TEXTS: Record<Locale, { message: string; notices: string; welcome: string }> = {
  es: {
    message: 'Tienes mensajes nuevos',
    notices: 'Tienes avisos nuevos',
    welcome: 'Listo: los avisos llegarán aquí',
  },
  ca: {
    message: 'Tens missatges nous',
    notices: 'Tens avisos nous',
    welcome: 'Fet: els avisos arribaran aquí',
  },
  en: {
    message: 'You have new messages',
    notices: 'You have new notifications',
    welcome: 'Done: notifications will arrive here',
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

type PushIdentity = Pick<Identity, 'pushTokens' | 'notificationPrefs' | 'directory'>;

/** Avisos con la app cerrada (NUC-16, TRV-04): dicen que hay algo, nunca qué ni de quién. */
export class PushNotices {
  private readonly logger = new Logger('Avisos push');
  private readonly lastMessage = new Map<string, number>();

  constructor(
    private readonly identity: PushIdentity,
    private readonly sender: PushSender,
    private readonly noticesOf: (target: PushTarget) => Promise<Notices>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** El primero, al unir la web de avisos: así se ve en el momento si llegan. */
  welcome(target: PushTarget): Promise<void> {
    return this.send(target, 'welcome', '/notificaciones');
  }

  /** Ha llegado un mensaje a un móvil que no está conectado. Nunca falla: el mensaje ya está. */
  async message(sessionId: string): Promise<void> {
    try {
      const at = this.now();
      if (at.getTime() - (this.lastMessage.get(sessionId) ?? 0) < MESSAGE_EVERY_MS) return;
      this.lastMessage.set(sessionId, at.getTime());
      const [target] = await this.identity.pushTokens.targets(sessionId);
      if (!target) return;
      const { topics, quietHours } = await this.identity.notificationPrefs.get(target.accountId);
      if (!topics.messages || (quietHours && isNight(at))) return;
      await this.send(target, 'message', '/mensajes');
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

  private async tell(target: PushTarget): Promise<void> {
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

  private async send(target: PushTarget, kind: keyof (typeof TEXTS)[Locale], href: string) {
    const push: Push = { title: 'LUMEN', body: TEXTS[target.language][kind], href, group: kind };
    if ((await this.sender.send(target, push)) === 'gone')
      await this.identity.pushTokens.forget(target.sessionId);
  }
}
