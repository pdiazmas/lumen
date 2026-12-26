import {
  DATING_PRODUCTS,
  LumenError,
  PLAN_PERKS,
  PLUS_DATING_PLAN,
  confirmPurchase,
  type DatingPlan,
  type PlanChange,
  type PlanPerks,
} from '@lumen/contracts';
import { eq, inArray } from 'drizzle-orm';
import type { CitasContext } from './context';
import { plans } from './schema';

const RANK: Record<DatingPlan, number> = { gratis: 0, plus: 1, premium: 2 };
const best = (a: DatingPlan, b: DatingPlan) => (RANK[b] > RANK[a] ? b : a);

/**
 * Planes de Citas (CIT-30). Cada compra la confirma en el servidor la tienda del Núcleo
 * (`StoreBilling`, simulada mientras no haya tiendas). LUMEN Plus también da plan de Citas (NUC-21):
 * cuenta el mejor de los dos.
 */
export class PlanService {
  constructor(private readonly ctx: CitasContext) {}

  /** Plan vigente, si viene de LUMEN Plus y el que se paga en Citas. */
  async current(
    accountId: string,
  ): Promise<{ plan: DatingPlan; fromPlus: boolean; own: DatingPlan }> {
    const [[row], tiers] = await Promise.all([
      this.ctx.db.select().from(plans).where(eq(plans.accountId, accountId)),
      this.ctx.identity.plusTiers([accountId]),
    ]);
    const own = row?.plan ?? 'gratis';
    const fromPlus = PLUS_DATING_PLAN[tiers[accountId] ?? 'gratis'];
    return { plan: best(own, fromPlus), fromPlus: RANK[fromPlus] > RANK[own], own };
  }

  async plan(accountId: string): Promise<DatingPlan> {
    return (await this.current(accountId)).plan;
  }

  async perks(accountId: string): Promise<PlanPerks> {
    return PLAN_PERKS[await this.plan(accountId)];
  }

  /** Quiénes de la lista tienen un plan con prioridad en Descubrir. */
  async prioritized(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const [rows, tiers] = await Promise.all([
      this.ctx.db.select().from(plans).where(inArray(plans.accountId, ids)),
      this.ctx.identity.plusTiers(ids),
    ]);
    const own = new Map(rows.map((r) => [r.accountId, r.plan]));
    return new Set(
      ids.filter((id) => {
        const plan = best(own.get(id) ?? 'gratis', PLUS_DATING_PLAN[tiers[id] ?? 'gratis']);
        return PLAN_PERKS[plan].priority;
      }),
    );
  }

  async change(accountId: string, { plan, purchase }: PlanChange): Promise<void> {
    if (plan === 'gratis') return this.purge(accountId);
    // Lo que LUMEN Plus ya da no se cobra dos veces.
    const [tier] = Object.values(await this.ctx.identity.plusTiers([accountId]));
    if (RANK[plan] <= RANK[PLUS_DATING_PLAN[tier ?? 'gratis']]) throw new LumenError('CONFLICT');
    if (!purchase) throw new Error('PlanChangeSchema exige la compra de un plan de pago.');
    await confirmPurchase(this.ctx.billing, purchase, DATING_PRODUCTS[plan]);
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
