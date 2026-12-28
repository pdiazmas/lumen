import { LumenError, type EnableSecondFactorRequest } from '@lumen/contracts';
import { hashServerPassword, isOutdated, verifyServerPassword } from '@lumen/crypto/password';
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { assertActive, tellAccessChanged, tellOwner } from './accounts';
import { isCommonPassword } from './common-passwords';
import type { IdentityContext } from './context';
import { lockAccount } from './db';
import { pendingLogins, secondFactors } from './schema';
import { seal, unseal } from './sealing';
import { assertOpen } from './sessions';

/** Fallos seguidos que se dejan pasar sin esperar. */
export const FREE_FAILURES = 5;
const FIRST_WAIT_SECONDS = 60;
/** Corta a propósito: también espera el dueño, que quizá no tenga otra forma de entrar. */
const LONGEST_WAIT_SECONDS = 15 * 60;
/** Cada cuántos fallos más se vuelve a avisar al dueño, si siguen. */
export const WARN_AGAIN_EVERY = 20;

/** Contraseña de la verificación en dos pasos, guardada con Argon2id (NUC-04). */
export class SecondFactorService {
  constructor(private readonly ctx: IdentityContext) {}

  /** `sessionId`: la sesión que la pone, que tiene que seguir abierta al guardarla. */
  async enable(
    accountId: string,
    req: EnableSecondFactorRequest,
    sessionId?: string,
  ): Promise<void> {
    if (isCommonPassword(req.password))
      throw new LumenError('VALIDATION_FAILED', undefined, [
        { path: 'password', message: 'Esa contraseña es de las más usadas. Elige otra.' },
      ]);
    const values = {
      passwordHash: await hashServerPassword(req.password),
      sealedHint: req.hint ? seal(this.ctx.keys, `hint:${accountId}`, req.hint) : null,
      createdAt: this.ctx.clock.now(),
      failures: 0,
      retryAt: null,
    };
    await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      if (sessionId) await assertOpen(tx, sessionId);
      await tx
        .insert(secondFactors)
        .values({ accountId, ...values })
        .onConflictDoUpdate({ target: secondFactors.accountId, set: values });
    });
    await tellAccessChanged(this.ctx, accountId);
  }

  /** Con la cuenta congelada no se quita: es una de las dos pruebas que la reactivan (NUC-25). */
  async disable(accountId: string, sessionId?: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      assertActive(await lockAccount(tx, accountId));
      if (sessionId) await assertOpen(tx, sessionId);
      await tx.delete(secondFactors).where(eq(secondFactors.accountId, accountId));
      await tx.delete(pendingLogins).where(eq(pendingLogins.accountId, accountId));
    });
    await tellAccessChanged(this.ctx, accountId);
  }

  async isEnabled(accountId: string): Promise<boolean> {
    return (await this.find(accountId)) !== undefined;
  }

  async hint(accountId: string): Promise<string | null> {
    const row = await this.find(accountId);
    return row?.sealedHint ? unseal(this.ctx.keys, `hint:${accountId}`, row.sealedHint) : null;
  }

  /**
   * Los fallos seguidos se cuentan por cuenta: quien lee los códigos puede abrir tantos pasos
   * intermedios como quiera. A partir del quinto hay que esperar cada vez más, y se avisa al dueño,
   * que puede entrar con su passkey mientras tanto. Si siguen, se le repite.
   */
  async check(accountId: string, password: string): Promise<void> {
    const row = await this.attempt(accountId);
    const right = await verifyServerPassword(row.passwordHash, password).catch(
      async (error: unknown) => {
        await this.settle(accountId, row.failures - 1);
        throw error;
      },
    );
    if (!right) {
      if (row.failures % WARN_AGAIN_EVERY === FREE_FAILURES)
        await tellOwner(this.ctx, accountId, 'password_guessing').catch(() => {});
      throw new LumenError('INVALID_CREDENTIALS');
    }
    await this.accepted(row, password);
  }

  /**
   * Para reactivar la cuenta, que ya cuenta sus intentos por selfie: ni espera por lo que haya
   * fallado otra persona al entrar ni le suma fallos.
   */
  async checkWithoutWait(accountId: string, password: string): Promise<void> {
    const row = await this.find(accountId);
    if (!row || !(await verifyServerPassword(row.passwordHash, password)))
      throw new LumenError('INVALID_CREDENTIALS');
    await this.accepted(row, password);
  }

  private async accepted(
    { accountId, passwordHash }: typeof secondFactors.$inferSelect,
    password: string,
  ): Promise<void> {
    await this.settle(accountId, 0);
    if (!isOutdated(passwordHash)) return;
    // Si la han cambiado mientras tanto, manda la nueva.
    await this.ctx.db
      .update(secondFactors)
      .set({ passwordHash: await hashServerPassword(password) })
      .where(
        and(eq(secondFactors.accountId, accountId), eq(secondFactors.passwordHash, passwordHash)),
      );
  }

  /** Cuenta el intento antes de mirarlo: muchos a la vez no dan más intentos. */
  private async attempt(accountId: string) {
    const now = this.ctx.clock.now();
    const failures = sql`${secondFactors.failures} + 1`;
    const wait = sql`least(${FIRST_WAIT_SECONDS} * power(2, least(${secondFactors.failures} + 1 - ${FREE_FAILURES}, 10)), ${LONGEST_WAIT_SECONDS})`;
    const [row] = await this.ctx.db
      .update(secondFactors)
      .set({
        failures,
        retryAt: sql`case when ${failures} >= ${FREE_FAILURES} then ${now.toISOString()}::timestamptz + ${wait} * interval '1 second' end`,
      })
      .where(
        and(
          eq(secondFactors.accountId, accountId),
          or(isNull(secondFactors.retryAt), lte(secondFactors.retryAt, now)),
        ),
      )
      .returning();
    if (row) return row;
    const waiting = await this.find(accountId);
    if (!waiting?.retryAt) throw new LumenError('INVALID_CREDENTIALS');
    const seconds = Math.ceil((waiting.retryAt.getTime() - now.getTime()) / 1000);
    throw new LumenError('RATE_LIMITED', undefined, undefined, Math.max(1, seconds));
  }

  private async settle(accountId: string, failures: number): Promise<void> {
    await this.ctx.db
      .update(secondFactors)
      .set({ failures, retryAt: null })
      .where(eq(secondFactors.accountId, accountId));
  }

  private async find(accountId: string) {
    const [row] = await this.ctx.db
      .select()
      .from(secondFactors)
      .where(eq(secondFactors.accountId, accountId));
    return row;
  }
}
