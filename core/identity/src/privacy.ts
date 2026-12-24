import { desc, eq, isNotNull } from 'drizzle-orm';
import { accountContacts, describeAccount, findAccount } from './accounts';
import type { BlockService } from './blocks';
import type { ConsentService } from './consents';
import type { IdentityContext } from './context';
import { lockAccount } from './db';
import type { ModeService } from './modes';
import type { NotificationPrefsService } from './notification-prefs';
import type { PasskeyService } from './passkeys';
import type { PlusService } from './plus';
import type { Principal, SessionService } from './sessions';
import {
  accounts,
  contacts,
  invitations,
  passkeys,
  pendingLogins,
  recoveries,
  secondFactors,
  sessions,
  verifications,
} from './schema';

/** Derechos RGPD sobre los datos de identidad: copia completa y borrado de la cuenta (NUC-17). */
export class PrivacyService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly modes: ModeService,
    private readonly consents: ConsentService,
    private readonly sessions: SessionService,
    private readonly passkeys: PasskeyService,
    private readonly plus: PlusService,
    private readonly blocks: BlockService,
    private readonly notificationPrefs: NotificationPrefsService,
  ) {}

  /** Parte «Cuenta y ajustes» de la copia: todo lo que el módulo de identidad guarda del usuario. */
  async exportAccount(principal: Principal) {
    const { accountId } = principal;
    const row = await findAccount(this.ctx, accountId);
    return {
      account: await describeAccount(this.ctx, accountId),
      createdAt: row.createdAt.toISOString(),
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      contacts: (await accountContacts(this.ctx, accountId)).map((c) => ({
        ...c,
        addedAt: c.addedAt.toISOString(),
      })),
      modes: await this.modes.list(accountId),
      consents: await this.consents.history(accountId),
      sessions: await this.sessions.list(principal),
      ...(await this.records(accountId)),
      blocked: await this.blocks.list(accountId),
      notifications: await this.notificationPrefs.get(accountId),
      passkeys: await this.passkeys.list(accountId),
      plus: await this.plus.status(accountId),
    };
  }

  /**
   * Historiales de la cuenta: dispositivos, comprobaciones de identidad, recuperaciones e
   * invitaciones. De las demás personas solo va la fecha: sus datos son suyos.
   */
  private async records(accountId: string) {
    const { db } = this.ctx;
    const [devices, checks, recovered, invited] = await Promise.all([
      db
        .select({
          deviceName: sessions.deviceName,
          platform: sessions.platform,
          createdAt: sessions.createdAt,
          lastSeenAt: sessions.lastSeenAt,
          closedAt: sessions.revokedAt,
        })
        .from(sessions)
        .where(eq(sessions.accountId, accountId))
        .orderBy(desc(sessions.createdAt)),
      db
        .select({
          status: verifications.status,
          adult: verifications.isAdult,
          startedAt: verifications.createdAt,
          completedAt: verifications.completedAt,
        })
        .from(verifications)
        .where(eq(verifications.accountId, accountId)),
      db
        .select({ status: recoveries.status, startedAt: recoveries.createdAt })
        .from(recoveries)
        .where(eq(recoveries.accountId, accountId)),
      db
        .select({ invitedAt: invitations.acceptedAt })
        .from(invitations)
        .where(eq(invitations.inviterId, accountId)),
    ]);
    return { deviceHistory: devices, verifications: checks, recoveries: recovered, invited };
  }

  /**
   * Empieza la baja: desde aquí nadie entra ni ve la cuenta, y su contacto queda libre para otra.
   * Sus datos se borran a continuación; si algo falla, se reintenta (`pendingDeletions`).
   */
  async beginDeletion(accountId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      await tx
        .update(accounts)
        .set({ deletingAt: this.ctx.clock.now(), username: null, displayName: null })
        .where(eq(accounts.id, accountId));
      for (const table of [contacts, passkeys, secondFactors, pendingLogins])
        await tx.delete(table).where(eq(table.accountId, accountId));
    });
    await this.sessions.closeAll(accountId);
  }

  /** Cuentas con la baja empezada y sin terminar. */
  async pendingDeletions(): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(isNotNull(accounts.deletingAt));
    return rows.map((row) => row.id);
  }

  /** Borra la cuenta y, en cascada, todo lo que cuelga de ella: sesiones, contactos, modos, consentimientos. */
  async deleteAccount(accountId: string): Promise<void> {
    await findAccount(this.ctx, accountId);
    await this.ctx.db.delete(accounts).where(eq(accounts.id, accountId));
  }
}
