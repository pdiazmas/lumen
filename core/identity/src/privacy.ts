import { eq } from 'drizzle-orm';
import { describeAccount, findAccount } from './accounts';
import type { ConsentService } from './consents';
import type { IdentityContext } from './context';
import type { ModeService } from './modes';
import type { PasskeyService } from './passkeys';
import type { Principal, SessionService } from './sessions';
import { accounts, contacts } from './schema';
import { unseal } from './sealing';

/** Derechos RGPD sobre los datos de identidad: copia completa y borrado de la cuenta (NUC-17). */
export class PrivacyService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly modes: ModeService,
    private readonly consents: ConsentService,
    private readonly sessions: SessionService,
    private readonly passkeys: PasskeyService,
  ) {}

  /** Parte «Cuenta y ajustes» de la copia: todo lo que el módulo de identidad guarda del usuario. */
  async exportAccount(principal: Principal) {
    const { accountId } = principal;
    const row = await findAccount(this.ctx, accountId);
    const contactRows = await this.ctx.db
      .select()
      .from(contacts)
      .where(eq(contacts.accountId, accountId));
    return {
      account: await describeAccount(this.ctx, accountId),
      createdAt: row.createdAt.toISOString(),
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      contacts: contactRows.map((c) => ({
        channel: c.channel,
        value: unseal(this.ctx.keys, `contact:${accountId}`, c.sealedValue),
        addedAt: c.createdAt.toISOString(),
      })),
      modes: await this.modes.list(accountId),
      consents: await this.consents.history(accountId),
      sessions: await this.sessions.list(principal),
      passkeys: await this.passkeys.list(accountId),
    };
  }

  /** Borra la cuenta y, en cascada, todo lo que cuelga de ella: sesiones, contactos, modos, consentimientos. */
  async deleteAccount(accountId: string): Promise<void> {
    await findAccount(this.ctx, accountId);
    await this.ctx.db.delete(accounts).where(eq(accounts.id, accountId));
  }
}
