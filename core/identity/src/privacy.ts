import { eq, sql } from 'drizzle-orm';
import { accountContacts, describeAccount, findAccount } from './accounts';
import type { ConsentService } from './consents';
import type { IdentityContext } from './context';
import type { ModeService } from './modes';
import type { PasskeyService } from './passkeys';
import type { PlusService } from './plus';
import type { Principal, SessionService } from './sessions';
import { accounts } from './schema';

/** Derechos RGPD sobre los datos de identidad: copia completa y borrado de la cuenta (NUC-17). */
export class PrivacyService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly modes: ModeService,
    private readonly consents: ConsentService,
    private readonly sessions: SessionService,
    private readonly passkeys: PasskeyService,
    private readonly plus: PlusService,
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
      passkeys: await this.passkeys.list(accountId),
      plus: await this.plus.status(accountId),
    };
  }

  /** Borra la cuenta y, en cascada, todo lo que cuelga de ella: sesiones, contactos, modos, consentimientos. */
  /**
   * Cuentas borradas después de la copia a la que se ha vuelto, si el equipo ha pedido repetir sus
   * bajas: la lista la deja `backup.js repetir-bajas`.
   */
  async deletionsToRepeat(): Promise<string[]> {
    const { rows } = (await this.ctx.db.execute(
      sql`select to_regclass('server.deleted_accounts') is not null as asked`,
    )) as { rows: { asked: boolean }[] };
    if (!rows[0]?.asked) return [];
    const pending = await this.ctx.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(sql`${accounts.id} in (select id from server.deleted_accounts)`);
    return pending.map(({ id }) => id);
  }

  /** Una baja ha empezado: si el servidor se para a medias, consta para acabarla (DOR-06). */
  async deletionStarted(accountId: string): Promise<void> {
    await this.ctx.db.execute(sql`create schema if not exists server`);
    await this.ctx.db.execute(
      sql`create table if not exists server.deleted_accounts (id uuid primary key)`,
    );
    await this.ctx.db.execute(
      sql`insert into server.deleted_accounts values (${accountId}) on conflict do nothing`,
    );
  }

  /** Ha acabado, o no se ha podido hacer y ya se le ha dicho a quien la pidió. */
  async deletionEnded(accountId: string): Promise<void> {
    await this.ctx.db.execute(sql`delete from server.deleted_accounts where id = ${accountId}`);
  }

  async deleteAccount(accountId: string): Promise<void> {
    await findAccount(this.ctx, accountId);
    await this.ctx.db.delete(accounts).where(eq(accounts.id, accountId));
  }
}
