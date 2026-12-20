import { NOTIFICATION_DEFAULTS, type NotificationPrefs } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { notificationPrefs } from './schema';

/** Preferencias de avisos por pilar (NUC-16). Sin guardar, valen los valores por defecto. */
export class NotificationPrefsService {
  constructor(private readonly ctx: IdentityContext) {}

  async get(accountId: string): Promise<NotificationPrefs> {
    const [row] = await this.ctx.db
      .select()
      .from(notificationPrefs)
      .where(eq(notificationPrefs.accountId, accountId));
    return row?.prefs ?? NOTIFICATION_DEFAULTS;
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
