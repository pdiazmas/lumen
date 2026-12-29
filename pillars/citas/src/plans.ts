import {
  DATING_PRODUCTS,
  LumenError,
  PLAN_PERKS,
  PLUS_DATING_PLAN,
  confirmPurchase,
  type DatingPlan,
  type PlanChange,
  type PlanPerks,
  type StaffDating,
} from '@lumen/contracts';
import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { CitasContext } from './context';
import type { RemovalService } from './removals';
import { plans } from './schema';

/** Lo que se tarda en reclamar un cobro. */
const LEFT_MS = 365 * 24 * 3600_000;
const active = isNull(plans.leftAt);

/** Lo que tiene todo el mundo si no se vende ningún plan (D-282). */
const OPEN_PLAN: DatingPlan = 'plus';

const RANK: Record<DatingPlan, number> = { gratis: 0, plus: 1, premium: 2 };
const best = (a: DatingPlan, b: DatingPlan) => (RANK[b] > RANK[a] ? b : a);

/**
 * Planes de Citas (CIT-30). Cada compra la confirma en el servidor la tienda del Núcleo
 * (`StoreBilling`, simulada mientras no haya tiendas). LUMEN Plus también da plan de Citas (NUC-21):
 * cuenta el mejor de los dos.
 */
export class PlanService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly removals: RemovalService,
  ) {}

  /** Plan vigente, si viene de LUMEN Plus y el que se paga en Citas. */
  async current(
    accountId: string,
  ): Promise<{ plan: DatingPlan; fromPlus: boolean; own: DatingPlan }> {
    if (!this.ctx.billing) return { plan: OPEN_PLAN, fromPlus: false, own: 'gratis' };
    const [[row], tiers] = await Promise.all([
      this.ctx.db
        .select()
        .from(plans)
        .where(and(eq(plans.accountId, accountId), active)),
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
    if (!ids.length || !this.ctx.billing) return new Set();
    const [rows, tiers] = await Promise.all([
      this.ctx.db
        .select()
        .from(plans)
        .where(and(inArray(plans.accountId, ids), active)),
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
    if (plan === 'gratis') return this.leave(accountId);
    await this.assertUsable(accountId);
    // Lo que LUMEN Plus ya da no se cobra dos veces.
    const [tier] = Object.values(await this.ctx.identity.plusTiers([accountId]));
    if (RANK[plan] <= RANK[PLUS_DATING_PLAN[tier ?? 'gratis']]) throw new LumenError('CONFLICT');
    if (!purchase) throw new Error('PlanChangeSchema exige la compra de un plan de pago.');
    await confirmPurchase(this.ctx.billing, purchase, DATING_PRODUCTS[plan]);
    const since = this.ctx.clock.now();
    await this.ctx.db
      .insert(plans)
      .values({ accountId, plan, since })
      .onConflictDoUpdate({ target: plans.accountId, set: { plan, since, leftAt: null } });
  }

  /** Dejar el plan: sus ventajas se acaban ahora. */
  async leave(accountId: string): Promise<void> {
    await this.ctx.db
      .update(plans)
      .set({ leftAt: this.ctx.clock.now() })
      .where(and(eq(plans.accountId, accountId), active));
  }

  /** Lo que soporte necesita para atender una baja o un desistimiento. */
  async forStaff(accountId: string): Promise<StaffDating['plan']> {
    const [row] = await this.ctx.db.select().from(plans).where(eq(plans.accountId, accountId));
    if (!row) return null;
    const { plan, since, leftAt } = row;
    return { plan, since: since.toISOString(), leftAt: leftAt?.toISOString() ?? null };
  }

  async purgeExpired(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - LEFT_MS);
    await this.ctx.db.delete(plans).where(lt(plans.leftAt, before));
  }

  /** Con una medida del equipo no se ve a nadie ni te ven: no se cobra por eso. */
  private async assertUsable(accountId: string): Promise<void> {
    await this.removals.assertActive(accountId);
    const [visible] = await this.ctx.identity.profiles([accountId]);
    if (!visible) throw new LumenError('FORBIDDEN');
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(plans).where(eq(plans.accountId, accountId));
  }
}
