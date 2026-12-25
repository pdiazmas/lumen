import { and, desc, eq } from 'drizzle-orm';
import { accountContacts, describeAccount, findAccount, openContact } from './accounts';
import type { BlockService } from './blocks';
import type { ConsentService } from './consents';
import type { IdentityContext } from './context';
import type { ModeService } from './modes';
import type { NotificationPrefsService } from './notification-prefs';
import type { PasskeyService } from './passkeys';
import type { PlusService } from './plus';
import type { Principal, SessionService } from './sessions';
import {
  accounts,
  closedContacts,
  contacts,
  deletedAccounts,
  invitations,
  previousUsernames,
  recoveries,
  removedContacts,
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
    const [devices, checks, recovered, invited, removed, names] = await Promise.all([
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
      db.select().from(removedContacts).where(eq(removedContacts.accountId, accountId)),
      db
        .select({
          username: previousUsernames.username,
          changedAt: previousUsernames.changedAt,
        })
        .from(previousUsernames)
        .where(eq(previousUsernames.accountId, accountId)),
    ]);
    return {
      deviceHistory: devices,
      verifications: checks,
      recoveries: recovered,
      invited,
      removedContacts: removed.map((row) => ({
        ...openContact(this.ctx, { ...row, createdAt: row.addedAt }),
        removedAt: row.removedAt,
      })),
      previousUsernames: names,
    };
  }

  /**
   * Bajas a medias y, si el equipo lo ha pedido con `backup.js repetir-bajas`, las posteriores a la
   * copia a la que se ha vuelto. También las que ya no tienen cuenta: les falta la última limpieza.
   */
  async deletionsToRepeat(): Promise<string[]> {
    const pending = await this.ctx.db.select().from(deletedAccounts);
    return pending.map(({ id }) => id);
  }

  /** Una baja ha empezado: si el servidor se para a medias, consta para acabarla (DOR-06). */
  async deletionStarted(accountId: string): Promise<void> {
    await this.ctx.db.insert(deletedAccounts).values({ id: accountId }).onConflictDoNothing();
  }

  /** Ha acabado, o no se ha podido hacer y ya se le ha dicho a quien la pidió. */
  async deletionEnded(accountId: string): Promise<void> {
    await this.ctx.db.delete(deletedAccounts).where(eq(deletedAccounts.id, accountId));
  }

  /**
   * Borra la cuenta y, en cascada, todo lo que cuelga de ella: sesiones, contactos, modos,
   * consentimientos. Si estaba cerrada, queda la huella de sus contactos: borrarla no puede servir
   * para volver a entrar como si nada.
   */
  async deleteAccount(accountId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const own = await tx
        .select({ digest: contacts.digest })
        .from(contacts)
        .innerJoin(accounts, eq(accounts.id, contacts.accountId))
        .where(and(eq(accounts.id, accountId), eq(accounts.moderation, 'cerrada')));
      const deletedAt = this.ctx.clock.now();
      if (own.length)
        await tx
          .insert(closedContacts)
          .values(own.map(({ digest }) => ({ digest, deletedAt })))
          .onConflictDoUpdate({ target: closedContacts.digest, set: { deletedAt } });
      await tx.delete(accounts).where(eq(accounts.id, accountId));
    });
  }
}
