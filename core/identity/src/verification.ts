import {
  LumenError,
  type VerificationResult,
  type VerificationOutcome,
  type VerificationState,
} from '@lumen/contracts';
import { and, eq, inArray, ne, notExists } from 'drizzle-orm';
import type { IdentityContext } from './context';
import type { IdentityTx } from './db';
import { PlusService } from './plus';
import { accounts, recoveries, verifications } from './schema';

/** Traduce la respuesta del proveedor al estado de la cuenta. Sin mayoría de edad no hay aprobación (NUC-06). */
function toState({ status, isAdult }: VerificationOutcome): VerificationState {
  if (status === 'approved') return isAdult === true ? 'approved' : 'underage';
  if (status === 'rejected') return 'rejected';
  return 'pending';
}

/** Qué sobra de cada cosa al conseguirla. Una que sigue en marcha aún puede decir que es menor. */
const LEFTOVER = {
  identity: ['needs_review'],
  reactivate: ['pending', 'needs_review'],
} as const;

/**
 * Conseguido aquello para lo que eran (la insignia o reactivar la cuenta), las comprobaciones que
 * esperaban a alguien sobran. Las de una recuperación siguen.
 */
export async function dropUndecided(
  db: IdentityContext['db'] | IdentityTx,
  accountId: string,
  purpose: keyof typeof LEFTOVER,
): Promise<void> {
  await db
    .delete(verifications)
    .where(
      and(
        eq(verifications.accountId, accountId),
        eq(verifications.purpose, purpose),
        inArray(verifications.status, LEFTOVER[purpose]),
        notExists(
          db.select().from(recoveries).where(eq(recoveries.verificationId, verifications.id)),
        ),
      ),
    );
}

/** Verificación de identidad y edad con el proveedor (NUC-05, NUC-06, NUC-07). */
export class VerificationService {
  constructor(private readonly ctx: IdentityContext) {}

  async start(accountId: string): Promise<{ sessionId: string; url?: string }> {
    const [row] = await this.ctx.db
      .select({ verification: accounts.verification, status: accounts.status })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    const purpose = row?.status === 'frozen' ? 'reactivate' : 'identity';
    // Un resultado de menor de edad es definitivo: no se borra pidiendo otra verificación (SEG-47).
    if (purpose === 'identity' && row?.verification === 'underage')
      throw new LumenError('FORBIDDEN');
    // Con la insignia puesta no hay nada que ganar, y una sesión robada podría perderla.
    if (purpose === 'identity' && row?.verification === 'approved')
      throw new LumenError('CONFLICT');
    // La que ya está mirando una persona sirve: otra sería una segunda revisión de lo mismo.
    if (purpose === 'identity' && row?.verification === 'pending') {
      const [waiting] = await this.ctx.db
        .select({ id: verifications.id })
        .from(verifications)
        .where(
          and(
            eq(verifications.accountId, accountId),
            eq(verifications.purpose, 'identity'),
            eq(verifications.status, 'needs_review'),
          ),
        )
        .limit(1);
      if (waiting) return { sessionId: waiting.id };
    }
    const { sessionId, url } = await this.ctx.verifier.start(accountId);
    // El proveedor puede devolver la que se dejó a medias: vale para lo que se pide ahora.
    await this.ctx.db
      .insert(verifications)
      .values({
        id: sessionId,
        accountId,
        purpose,
        status: 'pending',
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoUpdate({
        target: verifications.id,
        set: { purpose },
        setWhere: and(eq(verifications.accountId, accountId), eq(verifications.status, 'pending')),
      });
    return { sessionId, ...(url ? { url } : {}) };
  }

  /**
   * Consulta el resultado. Solo guarda el estado y si es mayor de edad, nunca datos del documento.
   * La de reactivar una cuenta congelada es solo un selfie: ni da la insignia ni la quita.
   */
  async complete(accountId: string, sessionId: string): Promise<VerificationResult> {
    const [session] = await this.ctx.db
      .select()
      .from(verifications)
      .where(and(eq(verifications.id, sessionId), eq(verifications.accountId, accountId)));
    if (!session) throw new LumenError('NOT_FOUND');
    // Ya decidida (por el proveedor o, en revisión manual, por el personal): no se vuelve a pedir.
    if (session.status === 'approved' || session.status === 'rejected')
      return { verification: toState({ status: session.status, isAdult: session.isAdult }) };

    const { status, isAdult } = await this.ctx.verifier.result(sessionId);
    if (status === 'pending') return this.unfinished(session);
    if (status === 'abandoned') {
      await this.ctx.db
        .delete(verifications)
        .where(and(eq(verifications.id, sessionId), eq(verifications.status, 'pending')));
      return session.purpose === 'reactivate'
        ? { verification: 'rejected' }
        : this.unfinished(session);
    }
    const result = { status, isAdult };
    const now = this.ctx.clock.now();
    const [kept] = await this.ctx.db
      .update(verifications)
      .set({ ...result, completedAt: now })
      .where(
        and(
          eq(verifications.id, sessionId),
          inArray(verifications.status, ['pending', 'needs_review']),
        ),
      )
      .returning({ id: verifications.id });
    // El equipo ha decidido mientras contestaba el proveedor: vale lo del equipo.
    if (!kept) return this.complete(accountId, sessionId);
    if (session.purpose === 'reactivate') return { verification: toState(result) };
    const account = await this.setState(accountId, toState(result));
    return { verification: account === 'underage' ? account : toState(result) };
  }

  /**
   * Quien cerró la página del proveedor antes de tiempo no vuelve a preguntar: se mira por él cómo
   * acabó. Devuelve las cuentas que han resultado ser de un menor.
   */
  async settle(): Promise<string[]> {
    const open = await this.ctx.db
      .select({ id: verifications.id, accountId: verifications.accountId })
      .from(verifications)
      .where(and(eq(verifications.purpose, 'identity'), eq(verifications.status, 'pending')));
    const underage: string[] = [];
    let failure: unknown;
    for (const { id, accountId } of open) {
      try {
        const { verification } = await this.complete(accountId, id);
        if (verification === 'underage') underage.push(accountId);
      } catch (error) {
        failure = error;
      }
    }
    // Que falle una no deja sin mirar las demás; si no hay a quién avisar, se dice la avería.
    if (failure && underage.length === 0) throw failure;
    return underage;
  }

  /** Sin terminar no cambia nada: la cuenta sigue como estaba. */
  private async unfinished({
    accountId,
    purpose,
  }: Pick<
    typeof verifications.$inferSelect,
    'accountId' | 'purpose'
  >): Promise<VerificationResult> {
    if (purpose === 'reactivate') return { verification: 'pending' };
    const [row] = await this.ctx.db
      .select({ verification: accounts.verification })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    return { verification: row?.verification ?? 'none' };
  }

  /** Para los pilares que la exigen (Banco, Citas, Trabajo). */
  async assertVerified(accountId: string): Promise<void> {
    const [row] = await this.ctx.db
      .select({ verification: accounts.verification })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    if (row?.verification !== 'approved') throw new LumenError('FORBIDDEN');
  }

  /**
   * Guarda el estado y devuelve el que queda. «Menor de edad» es definitivo, venga de la sesión que
   * venga (SEG-47), y es lo único que quita la insignia: una comprobación nueva que falla
   * (reactivar, recuperar) no se la quita a quien ya la tiene.
   */
  private async setState(
    accountId: string,
    verification: VerificationState,
  ): Promise<VerificationState> {
    const overridesBadge = verification === 'approved' || verification === 'underage';
    const [updated] = await this.ctx.db
      .update(accounts)
      .set({ verification, verifiedAt: verification === 'approved' ? this.ctx.clock.now() : null })
      .where(
        and(
          eq(accounts.id, accountId),
          ne(accounts.verification, 'underage'),
          overridesBadge ? undefined : ne(accounts.verification, 'approved'),
        ),
      )
      .returning({ id: accounts.id });
    if (updated) {
      if (verification === 'approved') await dropUndecided(this.ctx.db, accountId, 'identity');
      // Lo que da Plus es de Citas, donde ya no puede entrar: que no se le siga cobrando.
      if (verification === 'underage') await new PlusService(this.ctx).cancel(accountId);
      return verification;
    }
    const [row] = await this.ctx.db
      .select({ verification: accounts.verification })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    return row?.verification ?? verification;
  }
}
