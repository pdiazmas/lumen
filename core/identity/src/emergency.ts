import { LumenError, type UnfreezeRequest } from '@lumen/contracts';
import { and, eq, gt } from 'drizzle-orm';
import { findAccount } from './accounts';
import type { IdentityContext } from './context';
import { lockAccount } from './db';
import type { PasskeyService } from './passkeys';
import type { SecondFactorService } from './second-factor';
import type { Principal, SessionService } from './sessions';
import { accounts, passkeys, pendingLogins, secondFactors, verifications } from './schema';

/**
 * Bloqueo de emergencia (NUC-25): congela la cuenta y cierra las demás sesiones. Los módulos de
 * pagos y tarjetas consultan el estado de la cuenta y se niegan a operar mientras esté congelada.
 */
export class EmergencyService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly sessions: SessionService,
    private readonly passkeys: PasskeyService,
    private readonly secondFactor: SecondFactorService,
  ) {}

  /**
   * Reactivar pide passkey o contraseña: sin ninguna de las dos, congelar dejaría la cuenta sin
   * vuelta (SEG-06), así que no se congela.
   */
  async freeze(principal: Principal): Promise<void> {
    const { accountId } = principal;
    await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      const proofs = await Promise.all(
        [passkeys, secondFactors].map((table) =>
          tx.select({ id: table.accountId }).from(table).where(eq(table.accountId, accountId)),
        ),
      );
      if (!proofs.flat().length) throw new LumenError('CONFLICT');
      await tx
        .update(accounts)
        .set({ status: 'frozen', frozenAt: this.ctx.clock.now() })
        .where(eq(accounts.id, accountId));
      // Quien ya había metido el código no termina de entrar.
      await tx.delete(pendingLogins).where(eq(pendingLogins.accountId, accountId));
    });
    await this.sessions.closeOthers(principal);
  }

  /** Reactivar exige un selfie aprobado después de congelar y otra prueba: passkey o contraseña. */
  async unfreeze(accountId: string, req: UnfreezeRequest): Promise<void> {
    const account = await findAccount(this.ctx, accountId);
    if (account.status !== 'frozen' || !account.frozenAt) throw new LumenError('CONFLICT');
    const [selfie] = await this.ctx.db
      .select({ id: verifications.id })
      .from(verifications)
      .where(
        and(
          eq(verifications.id, req.verificationSessionId),
          eq(verifications.accountId, accountId),
          eq(verifications.status, 'approved'),
          eq(verifications.isAdult, true),
          gt(verifications.completedAt, account.frozenAt),
        ),
      );
    if (!selfie) throw new LumenError('FORBIDDEN');
    await this.checkProof(accountId, req.proof);
    await this.ctx.db
      .update(accounts)
      .set({ status: 'active', frozenAt: null })
      .where(eq(accounts.id, accountId));
  }

  private async checkProof(accountId: string, proof: UnfreezeRequest['proof']) {
    if (proof.kind === 'password') return this.secondFactor.check(accountId, proof.password);
    const owner = await this.passkeys.authenticate(proof.challengeId, proof.response);
    if (owner !== accountId) throw new LumenError('INVALID_CREDENTIALS');
  }
}
