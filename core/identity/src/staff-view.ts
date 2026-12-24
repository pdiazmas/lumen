import {
  LumenError,
  type AccountContact,
  type AccountFilter,
  type KycDecision,
  type KycReview,
  type StaffAccount,
} from '@lumen/contracts';
import { and, desc, eq, like, or, type SQL } from 'drizzle-orm';
import { accountContacts, findAccount, type AccountRow } from './accounts';
import type { IdentityContext } from './context';
import { accounts, verifications } from './schema';
import type { SessionService } from './sessions';

/** Cuenta para el panel interno, sin el recuento de denuncias (lo pone la moderación). */
export type StaffAccountView = Omit<StaffAccount, 'reports'>;

const FILTERS: Record<AccountFilter, SQL | undefined> = {
  todos: undefined,
  verificados: eq(accounts.verification, 'approved'),
  restringidos: or(eq(accounts.moderation, 'restringida'), eq(accounts.moderation, 'cerrada')),
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toView(row: AccountRow): StaffAccountView {
  const status =
    row.moderation === 'cerrada'
      ? 'cerrada'
      : row.moderation === 'restringida'
        ? 'restringida'
        : row.status === 'frozen'
          ? 'congelada'
          : 'activa';
  return {
    id: row.id,
    username: row.username,
    status,
    verification: row.verification,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Lo que la identidad enseña y deja hacer al personal (TRV-11, TRV-22): sin credenciales nunca
 * (SEC-36); el contacto solo si el servidor ya comprobó un acceso aprobado.
 */
export class StaffViewService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly sessions: SessionService,
  ) {}

  async search(query: string, filter: AccountFilter): Promise<StaffAccountView[]> {
    const q = query.replace(/^@/, '');
    const match = !q
      ? undefined
      : UUID.test(q)
        ? eq(accounts.id, q)
        : like(accounts.username, `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const rows = await this.ctx.db
      .select()
      .from(accounts)
      .where(and(match, FILTERS[filter]))
      .orderBy(desc(accounts.createdAt))
      .limit(50);
    return rows.map(toView);
  }

  async account(accountId: string): Promise<StaffAccountView> {
    return toView(await findAccount(this.ctx, accountId));
  }

  async contact(accountId: string): Promise<AccountContact> {
    const list = await accountContacts(this.ctx, accountId);
    const of = (channel: 'phone' | 'email') =>
      list.find((c) => c.channel === channel)?.value ?? null;
    return { phone: of('phone'), email: of('email') };
  }

  async verificationHistory(accountId: string) {
    return this.ctx.db
      .select({ status: verifications.status, at: verifications.createdAt })
      .from(verifications)
      .where(eq(verifications.accountId, accountId))
      .orderBy(desc(verifications.createdAt));
  }

  // Medidas de moderación (AccountModeration de @lumen/moderation).

  async restrict(accountId: string): Promise<void> {
    await this.setModeration(accountId, 'restringida');
  }

  /** Cierra la cuenta y todas sus sesiones al momento. */
  async close(accountId: string): Promise<void> {
    await this.setModeration(accountId, 'cerrada');
    await this.sessions.closeAll(accountId);
  }

  async reinstate(accountId: string): Promise<void> {
    await this.setModeration(accountId, 'none');
  }

  // Verificación de identidad en revisión manual (d-adm-kyc).

  async kycQueue(): Promise<KycReview[]> {
    const rows = await this.ctx.db
      .select({ session: verifications, username: accounts.username })
      .from(verifications)
      .innerJoin(accounts, eq(accounts.id, verifications.accountId))
      .where(eq(verifications.status, 'needs_review'))
      .orderBy(verifications.createdAt)
      .limit(50);
    return Promise.all(
      rows.map(async ({ session, username }) => ({
        sessionId: session.id,
        accountId: session.accountId,
        username,
        checks: await this.ctx.verifier.checks(session.id),
        createdAt: session.createdAt.toISOString(),
      })),
    );
  }

  /**
   * Decide una verificación en revisión. `nuevas-fotos` deja la cuenta sin verificar para que
   * vuelva a empezar. Devuelve la cuenta, para el registro de accesos.
   */
  async decideKyc(sessionId: string, { outcome }: KycDecision): Promise<string> {
    const [session] = await this.ctx.db
      .select()
      .from(verifications)
      .where(and(eq(verifications.id, sessionId), eq(verifications.status, 'needs_review')));
    if (!session) throw new LumenError('NOT_FOUND');
    const now = this.ctx.clock.now();
    const approved = outcome === 'aprobar';
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .update(verifications)
        .set({
          status: approved ? 'approved' : 'rejected',
          isAdult: approved ? true : session.isAdult,
          completedAt: now,
        })
        .where(eq(verifications.id, sessionId));
      await tx
        .update(accounts)
        .set({
          verification: approved ? 'approved' : outcome === 'rechazar' ? 'rejected' : 'none',
          verifiedAt: approved ? now : null,
        })
        .where(eq(accounts.id, session.accountId));
    });
    return session.accountId;
  }

  private async setModeration(accountId: string, moderation: AccountRow['moderation']) {
    const updated = await this.ctx.db
      .update(accounts)
      .set({ moderation, moderatedAt: moderation === 'none' ? null : this.ctx.clock.now() })
      .where(eq(accounts.id, accountId))
      .returning({ id: accounts.id });
    if (updated.length === 0) throw new LumenError('NOT_FOUND');
  }
}
