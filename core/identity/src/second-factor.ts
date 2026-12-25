import { LumenError, type EnableSecondFactorRequest } from '@lumen/contracts';
import { hashServerPassword, isOutdated, verifyServerPassword } from '@lumen/crypto/password';
import { and, eq } from 'drizzle-orm';
import { assertActive } from './accounts';
import type { IdentityContext } from './context';
import { lockAccount } from './db';
import { pendingLogins, secondFactors } from './schema';
import { seal, unseal } from './sealing';

/** Contraseña de la verificación en dos pasos, guardada con Argon2id (NUC-04). */
export class SecondFactorService {
  constructor(private readonly ctx: IdentityContext) {}

  async enable(accountId: string, req: EnableSecondFactorRequest): Promise<void> {
    const values = {
      passwordHash: await hashServerPassword(req.password),
      sealedHint: req.hint ? seal(this.ctx.keys, `hint:${accountId}`, req.hint) : null,
      createdAt: this.ctx.clock.now(),
    };
    await this.ctx.db
      .insert(secondFactors)
      .values({ accountId, ...values })
      .onConflictDoUpdate({ target: secondFactors.accountId, set: values });
  }

  /** Con la cuenta congelada no se quita: es una de las dos pruebas que la reactivan (NUC-25). */
  async disable(accountId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      assertActive(await lockAccount(tx, accountId));
      await tx.delete(secondFactors).where(eq(secondFactors.accountId, accountId));
      await tx.delete(pendingLogins).where(eq(pendingLogins.accountId, accountId));
    });
  }

  async isEnabled(accountId: string): Promise<boolean> {
    return (await this.find(accountId)) !== undefined;
  }

  async hint(accountId: string): Promise<string | null> {
    const row = await this.find(accountId);
    return row?.sealedHint ? unseal(this.ctx.keys, `hint:${accountId}`, row.sealedHint) : null;
  }

  async check(accountId: string, password: string): Promise<void> {
    const row = await this.find(accountId);
    if (!row || !(await verifyServerPassword(row.passwordHash, password)))
      throw new LumenError('INVALID_CREDENTIALS');
    if (!isOutdated(row.passwordHash)) return;
    // Si la han cambiado mientras tanto, manda la nueva.
    await this.ctx.db
      .update(secondFactors)
      .set({ passwordHash: await hashServerPassword(password) })
      .where(
        and(
          eq(secondFactors.accountId, accountId),
          eq(secondFactors.passwordHash, row.passwordHash),
        ),
      );
  }

  private async find(accountId: string) {
    const [row] = await this.ctx.db
      .select()
      .from(secondFactors)
      .where(eq(secondFactors.accountId, accountId));
    return row;
  }
}
