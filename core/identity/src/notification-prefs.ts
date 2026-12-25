import { NOTIFICATION_DEFAULTS, type NotificationPrefs } from '@lumen/contracts';
import { eq, sql } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { notificationPrefs } from './schema';

/**
 * Preferencias de avisos por pilar (NUC-16) y cuándo se vio el centro de avisos por última vez.
 * Sin guardar, valen los valores por defecto.
 */
export class NotificationPrefsService {
  constructor(private readonly ctx: IdentityContext) {}

  async get(accountId: string): Promise<NotificationPrefs> {
    const [row] = await this.ctx.db
      .select()
      .from(notificationPrefs)
      .where(eq(notificationPrefs.accountId, accountId));
    // Lo guardado antes de que existiera un tema no lo lleva: vale el valor por defecto.
    const topics = { ...NOTIFICATION_DEFAULTS.topics, ...row?.prefs.topics };
    return { ...NOTIFICATION_DEFAULTS, ...row?.prefs, topics };
  }

  async seenAt(accountId: string): Promise<Date | null> {
    const [row] = await this.ctx.db
      .select({ seenAt: notificationPrefs.seenAt })
      .from(notificationPrefs)
      .where(eq(notificationPrefs.accountId, accountId));
    return row?.seenAt ?? null;
  }

  /** Marca el centro de avisos como visto (TRV-04), sin tocar las preferencias ni retroceder. */
  async markSeen(accountId: string, at: Date): Promise<void> {
    await this.ctx.db
      .insert(notificationPrefs)
      .values({ accountId, prefs: NOTIFICATION_DEFAULTS, seenAt: at, updatedAt: at })
      .onConflictDoUpdate({
        target: notificationPrefs.accountId,
        set: { seenAt: sql`greatest(${notificationPrefs.seenAt}, excluded.seen_at)` },
      });
  }

  async set(accountId: string, prefs: NotificationPrefs): Promise<NotificationPrefs> {
    const values = { prefs, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(notificationPrefs)
      .values({ accountId, ...values })
      .onConflictDoUpdate({ target: notificationPrefs.accountId, set: values });
    return prefs;
  }
}
