import { LumenError } from '@lumen/contracts';
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import { removals } from './schema';

/** Retiradas de Citas por moderación (TRV-07). Son de la cuenta: siguen aunque borre el perfil. */
export class RemovalService {
  constructor(private readonly ctx: CitasContext) {}

  async of(accountId: string) {
    const [found] = await this.ctx.db
      .select()
      .from(removals)
      .where(eq(removals.accountId, accountId));
    return found;
  }

  /** Con el perfil retirado no se hace nada en Citas; sin perfil aún, sí (crearlo). */
  async assertActive(accountId: string): Promise<void> {
    if (await this.of(accountId)) throw new LumenError('FORBIDDEN');
  }

  /** Retira el perfil de una cuenta, o lo devuelve. */
  async set(accountId: string, removed: boolean): Promise<void> {
    const { db, clock } = this.ctx;
    if (!removed) return this.purge(accountId);
    await db
      .insert(removals)
      .values({ accountId, removedAt: clock.now() })
      // Una que venía de otra cuenta caducaba; la decidida sobre esta, no.
      .onConflictDoUpdate({ target: removals.accountId, set: { until: null } });
  }

  /** La de una cuenta anterior de la misma persona, hasta que pase su plazo. */
  async inherit(db: CitasDb, accountId: string, until: Date): Promise<void> {
    await db
      .insert(removals)
      .values({ accountId, removedAt: this.ctx.clock.now(), until })
      .onConflictDoNothing();
  }

  /** Levanta una heredada: un número de teléfono puede cambiar de manos. */
  async liftInherited(accountId: string): Promise<void> {
    const lifted = await this.ctx.db
      .delete(removals)
      .where(and(eq(removals.accountId, accountId), isNotNull(removals.until)))
      .returning();
    if (!lifted.length) throw new LumenError('CONFLICT');
  }

  /** Las heredadas que ya han pasado su plazo. */
  async purgeExpired(): Promise<void> {
    await this.ctx.db.delete(removals).where(lt(removals.until, this.ctx.clock.now()));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(removals).where(eq(removals.accountId, accountId));
  }
}
