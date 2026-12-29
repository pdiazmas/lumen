import type { CopyCoverage } from '@lumen/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { accountContacts, describeAccount, findAccount, openContact } from './accounts';
import type { BlockService } from './blocks';
import type { ConsentService } from './consents';
import type { IdentityContext } from './context';
import type { ModeService } from './modes';
import type { NotificationPrefsService } from './notification-prefs';
import type { PasskeyService } from './passkeys';
import { keepUsedPerks } from './perks';
import type { PlusService } from './plus';
import type { SecondFactorService } from './second-factor';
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

export const IDENTITY_COPY: CopyCoverage = {
  included: [
    ...['accounts', 'contacts', 'verifications', 'sessions', 'recoveries', 'invitations'],
    ...['removed_contacts', 'previous_usernames', 'modes', 'consents', 'blocks', 'passkeys'],
    ...['notification_prefs', 'second_factors', 'subscriptions'],
  ],
  omitted: {
    otp_challenges: 'códigos de un solo uso, que se borran en un día',
    pending_logins: 'entradas a medias, que caducan en minutos',
    webauthn_challenges: 'retos al azar de las passkeys, que caducan en minutos',
    push_tokens:
      'dirección técnica del móvil en quien reparte los avisos: no dice nada de la persona',
    approvals: 'permisos pedidos al móvil: caducan a los cinco minutos',
    push_links: 'huella de un código de media hora',
    session_tokens: 'huellas de las llaves de cada sesión: no dicen nada y no deben salir',
    closed_contacts: 'huellas de contactos de cuentas que ya no existen',
    used_perks: 'huellas de contactos de cuentas que ya no existen',
    deleted_accounts: 'bajas a medias: solo el id',
  },
};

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
    private readonly secondFactor: SecondFactorService,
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
    const [devices, checks, recovered, invited, removed, names, invitedBy, factor] =
      await Promise.all([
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
        db
          .select({ acceptedAt: invitations.acceptedAt })
          .from(invitations)
          .where(eq(invitations.inviteeId, accountId)),
        this.secondFactor.hint(accountId),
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
      acceptedInvitation: invitedBy[0] ?? null,
      passwordHint: factor,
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
   * para volver a entrar como si nada. Y si ya usó el mes gratis o una invitación, también consta.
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
      await keepUsedPerks(tx, accountId, deletedAt);
      await tx.delete(accounts).where(eq(accounts.id, accountId));
    });
  }
}
