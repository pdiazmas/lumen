import { PLAN_PERKS, type DatingPlan, type PlanPerks } from '@lumen/contracts';
import { eq, inArray } from 'drizzle-orm';
import type { CitasContext } from './context';
import { plans } from './schema';

/**
 * Planes de Citas (CIT-30). La compra es simulada: cambiar de plan no cobra nada. Cuando haya
 * tienda, el pago lo confirmará el adaptador de compras de LUMEN Plus (t034).
 */
export class PlanService {
  constructor(private readonly ctx: CitasContext) {}

  async plan(accountId: string): Promise<DatingPlan> {
    const [row] = await this.ctx.db.select().from(plans).where(eq(plans.accountId, accountId));
    return row?.plan ?? 'gratis';
  }

  async perks(accountId: string): Promise<PlanPerks> {
    return PLAN_PERKS[await this.plan(accountId)];
  }

  /** Quiénes de la lista tienen un plan con prioridad en Descubrir. */
  async prioritized(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.ctx.db.select().from(plans).where(inArray(plans.accountId, ids));
    return new Set(rows.filter((r) => PLAN_PERKS[r.plan].priority).map((r) => r.accountId));
  }

  async change(accountId: string, plan: DatingPlan): Promise<void> {
    if (plan === 'gratis') return this.purge(accountId);
    const since = this.ctx.clock.now();
    await this.ctx.db
      .insert(plans)
      .values({ accountId, plan, since })
      .onConflictDoUpdate({ target: plans.accountId, set: { plan, since } });
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(plans).where(eq(plans.accountId, accountId));
  }
}
