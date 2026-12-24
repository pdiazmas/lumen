import { LumenError, type VerificationResult, type VerificationState } from '@lumen/contracts';
import { and, eq } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { accounts, verifications } from './schema';

type ProviderResult = Awaited<ReturnType<IdentityContext['verifier']['result']>>;

/** Traduce la respuesta del proveedor al estado de la cuenta. Sin mayoría de edad no hay aprobación (NUC-06). */
function toState({ status, isAdult }: ProviderResult): VerificationState {
  if (status === 'approved') return isAdult === true ? 'approved' : 'underage';
  if (status === 'rejected') return 'rejected';
  return 'pending';
}

/** Verificación de identidad y edad con el proveedor (NUC-05, NUC-06, NUC-07). */
export class VerificationService {
  constructor(private readonly ctx: IdentityContext) {}

  async start(accountId: string): Promise<{ sessionId: string }> {
    // Un resultado de menor de edad es definitivo: no se borra pidiendo otra verificación (SEG-47).
    const [row] = await this.ctx.db
      .select({ verification: accounts.verification })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    if (row?.verification === 'underage') throw new LumenError('FORBIDDEN');
    const { sessionId } = await this.ctx.verifier.start(accountId);
    await this.ctx.db.insert(verifications).values({
      id: sessionId,
      accountId,
      status: 'pending',
      createdAt: this.ctx.clock.now(),
    });
    await this.setState(accountId, 'pending');
    return { sessionId };
  }

  /** Consulta el resultado. Solo guarda el estado y si es mayor de edad, nunca datos del documento. */
  async complete(accountId: string, sessionId: string): Promise<VerificationResult> {
    const [session] = await this.ctx.db
      .select()
      .from(verifications)
      .where(and(eq(verifications.id, sessionId), eq(verifications.accountId, accountId)));
    if (!session) throw new LumenError('NOT_FOUND');
    // Ya decidida (por el proveedor o, en revisión manual, por el personal): no se vuelve a pedir.
    if (session.status === 'approved' || session.status === 'rejected')
      return { verification: toState({ status: session.status, isAdult: session.isAdult }) };

    const result = await this.ctx.verifier.result(sessionId);
    const now = this.ctx.clock.now();
    await this.ctx.db
      .update(verifications)
      .set({
        status: result.status,
        isAdult: result.isAdult,
        completedAt: result.status === 'pending' ? null : now,
      })
      .where(eq(verifications.id, sessionId));
    const verification = toState(result);
    await this.setState(accountId, verification);
    return { verification };
  }

  /** Para los pilares que la exigen (Banco, Citas, Trabajo). */
  async assertVerified(accountId: string): Promise<void> {
    const [row] = await this.ctx.db
      .select({ verification: accounts.verification })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    if (row?.verification !== 'approved') throw new LumenError('FORBIDDEN');
  }

  /** Una comprobación nueva (reactivar, recuperar) no quita la insignia a quien ya la tiene. */
  private async setState(accountId: string, verification: VerificationState) {
    const [row] = await this.ctx.db
      .select({ verification: accounts.verification })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    if (row?.verification === 'approved' && verification !== 'approved') return;
    await this.ctx.db
      .update(accounts)
      .set({ verification, verifiedAt: verification === 'approved' ? this.ctx.clock.now() : null })
      .where(eq(accounts.id, accountId));
  }
}
