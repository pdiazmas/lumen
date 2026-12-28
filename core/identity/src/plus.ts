import {
  LumenError,
  PLUS_PERIOD_DAYS,
  PLUS_PRODUCTS,
  PLUS_TRIAL_DAYS,
  confirmPurchase,
  type PlusStatus,
  type PlusSubscribe,
  type PlusTier,
  type StaffPlus,
} from '@lumen/contracts';
import { eq, inArray } from 'drizzle-orm';
import { findAccount } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import { perkUsed } from './perks';
import { subscriptions } from './schema';

type Subscription = typeof subscriptions.$inferSelect;

const DAY = 86_400;

/**
 * LUMEN Plus (NUC-21). La tienda (`StoreBilling`) confirma cada compra en el servidor; mientras sea
 * la simulada no se cobra nada. La renovación mensual la haría la tienda: aquí se calcula al leer.
 */
export class PlusService {
  constructor(private readonly ctx: IdentityContext) {}

  async status(accountId: string): Promise<PlusStatus> {
    const row = await this.find(accountId);
    const now = this.ctx.clock.now();
    if (!row || this.expired(row, now))
      return {
        tier: 'gratis',
        trial: false,
        renewsAt: null,
        endsAt: null,
        trialAvailable: await this.trialAvailable(accountId, row),
      };
    const period = this.currentPeriodEnd(row, now);
    return {
      tier: row.tier,
      trial: !!row.trialEndsAt && now < row.trialEndsAt,
      renewsAt: row.cancelledAt ? null : period.toISOString(),
      endsAt: row.cancelledAt ? row.renewsAt.toISOString() : null,
      trialAvailable: false,
    };
  }

  /** Lo que soporte necesita para atender una baja o un desistimiento; sin suscripción, `null`. */
  async forStaff(accountId: string): Promise<StaffPlus | null> {
    const { tier, trial, endsAt } = await this.status(accountId);
    const row = await this.find(accountId);
    if (!row || tier === 'gratis') return null;
    return { tier, trial, startedAt: row.startedAt.toISOString(), endsAt };
  }

  /** Nivel vigente de varias cuentas, para los pilares (Citas da sus ventajas a Plus). */
  async tiers(ids: string[]): Promise<Record<string, PlusTier>> {
    if (!ids.length) return {};
    const now = this.ctx.clock.now();
    const rows = await this.ctx.db
      .select()
      .from(subscriptions)
      .where(inArray(subscriptions.accountId, ids));
    return Object.fromEntries(
      rows.filter((r) => !this.expired(r, now)).map((r) => [r.accountId, r.tier]),
    );
  }

  /**
   * Suscribirse o cambiar de nivel. El primer mes es gratis una sola vez por persona. Al subir, el nivel nuevo
   * vale al momento y la tienda cobra la diferencia de lo que queda de periodo (`plusChangeCents`),
   * que no cambia de fecha.
   */
  async subscribe(accountId: string, { tier, purchase }: PlusSubscribe): Promise<PlusStatus> {
    // Todo lo que da es de Citas, donde un menor no puede entrar.
    const account = await findAccount(this.ctx, accountId);
    if (account.verification === 'underage') throw new LumenError('FORBIDDEN');
    await confirmPurchase(this.ctx.billing, purchase, PLUS_PRODUCTS[tier]);
    const now = this.ctx.clock.now();
    const row = await this.find(accountId);
    if (row && !this.expired(row, now)) {
      await this.ctx.db
        .update(subscriptions)
        .set({ tier, cancelledAt: null, renewsAt: this.currentPeriodEnd(row, now) })
        .where(eq(subscriptions.accountId, accountId));
    } else {
      const trial = await this.trialAvailable(accountId, row);
      const renewsAt = addSeconds(now, (trial ? PLUS_TRIAL_DAYS : PLUS_PERIOD_DAYS) * DAY);
      const values = {
        tier,
        startedAt: now,
        trialEndsAt: trial ? renewsAt : (row?.trialEndsAt ?? null),
        renewsAt,
        cancelledAt: null,
      };
      await this.ctx.db
        .insert(subscriptions)
        .values({ accountId, ...values })
        .onConflictDoUpdate({ target: subscriptions.accountId, set: values });
    }
    return this.status(accountId);
  }

  /** Cancelar: las ventajas siguen hasta el final del periodo pagado (o de la prueba). */
  async cancel(accountId: string): Promise<PlusStatus> {
    const row = await this.find(accountId);
    const now = this.ctx.clock.now();
    if (row && !row.cancelledAt && !this.expired(row, now))
      await this.ctx.db
        .update(subscriptions)
        .set({ cancelledAt: now, renewsAt: this.currentPeriodEnd(row, now) })
        .where(eq(subscriptions.accountId, accountId));
    return this.status(accountId);
  }

  private async find(accountId: string): Promise<Subscription | undefined> {
    const [row] = await this.ctx.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.accountId, accountId));
    return row;
  }

  private async trialAvailable(accountId: string, row: Subscription | undefined) {
    return !row?.trialEndsAt && !(await perkUsed(this.ctx, accountId, 'trial'));
  }

  private expired(row: Subscription, now: Date) {
    return !!row.cancelledAt && now >= row.renewsAt;
  }

  /** Fin del periodo en curso: sin cancelar, la tienda renueva cada 30 días. */
  private currentPeriodEnd(row: Subscription, now: Date): Date {
    let end = row.renewsAt;
    while (!row.cancelledAt && end <= now) end = addSeconds(end, PLUS_PERIOD_DAYS * DAY);
    return end;
  }
}
