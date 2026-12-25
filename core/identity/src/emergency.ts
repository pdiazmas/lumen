import { LumenError, type UnfreezeRequest } from '@lumen/contracts';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { findAccount } from './accounts';
import type { IdentityContext } from './context';
import { lockAccount } from './db';
import type { PasskeyService } from './passkeys';
import type { SecondFactorService } from './second-factor';
import { dropUndecided } from './verification';
import { assertOpen, type Principal, type SessionService } from './sessions';
import { accounts, passkeys, pendingLogins, secondFactors, verifications } from './schema';

/** Contraseñas que se pueden fallar al reactivar con un mismo selfie. */
export const UNFREEZE_ATTEMPTS = 5;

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
    await this.sessions.closeOthers(principal, async (tx) => {
      await lockAccount(tx, accountId);
      await assertOpen(tx, principal.sessionId);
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
  }

  /**
   * Reactivar exige un selfie aprobado después de congelar y otra prueba: passkey o contraseña. Si
   * el selfie dice que es menor también se reactiva: congelada no podría ni llevarse ni borrar sus
   * datos. Los fallos se cuentan por selfie: quien ha entrado solo con el código no gasta los del
   * dueño. Y se cierran las demás sesiones: congelada, cualquiera con el código pudo abrir una.
   */
  async unfreeze(principal: Principal, req: UnfreezeRequest): Promise<void> {
    const { accountId } = principal;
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
          gt(verifications.completedAt, account.frozenAt),
          lt(verifications.failedProofs, UNFREEZE_ATTEMPTS),
        ),
      );
    if (!selfie) throw new LumenError('FORBIDDEN');
    await this.checkProof(accountId, selfie.id, req.proof);
    // Todo o nada: a medias quedaría dentro quien entró durante el bloqueo.
    await this.sessions.closeOthers(principal, async (tx) => {
      await lockAccount(tx, accountId);
      await assertOpen(tx, principal.sessionId);
      await tx
        .update(accounts)
        .set({ status: 'active', frozenAt: null })
        .where(eq(accounts.id, accountId));
      await dropUndecided(tx, accountId, 'reactivate');
    });
  }

  private async checkProof(
    accountId: string,
    selfieId: string,
    proof: UnfreezeRequest['proof'],
  ): Promise<void> {
    if (proof.kind === 'password') {
      // Se cuenta antes de mirarla: muchas a la vez no dan más intentos.
      const counted = await this.count(selfieId, 1);
      if (!counted) throw new LumenError('FORBIDDEN');
      await this.secondFactor
        .checkWithoutWait(accountId, proof.password)
        .catch(async (error: unknown) => {
          if ((error as { code?: string }).code !== 'INVALID_CREDENTIALS')
            await this.count(selfieId, -1);
          throw error;
        });
      return;
    }
    const owner = await this.passkeys.authenticate(proof.challengeId, proof.response);
    if (owner.accountId !== accountId) throw new LumenError('INVALID_CREDENTIALS');
  }

  private async count(selfieId: string, by: 1 | -1): Promise<boolean> {
    const counted = await this.ctx.db
      .update(verifications)
      .set({ failedProofs: sql`${verifications.failedProofs} + ${by}` })
      .where(
        and(
          eq(verifications.id, selfieId),
          by > 0 ? lt(verifications.failedProofs, UNFREEZE_ATTEMPTS) : undefined,
        ),
      )
      .returning({ id: verifications.id });
    return counted.length > 0;
  }
}
