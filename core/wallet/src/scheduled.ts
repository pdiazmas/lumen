import {
  LumenError,
  SCHEDULED_PAYMENTS_MAX,
  SCHEDULE_AHEAD_DAYS,
  type SchedulePeriod,
  type ScheduledPayment,
  type ScheduledPaymentCreate,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, eq, isNull, lte } from 'drizzle-orm';
import type { WalletContext } from './context';
import type { PaymentService } from './payments';
import { scheduledPayments } from './schema';

type ScheduledRow = typeof scheduledPayments.$inferSelect;

const DAY_MS = 24 * 3600_000;
/** Pagos vencidos que se intentan en cada pasada. */
const RUN_BATCH = 200;

export const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (day: string, days: number) => dayOf(new Date(Date.parse(day) + days * DAY_MS));

/** El mismo día del mes siguiente; si no existe (el 31), el último que haya. */
function nextMonth(day: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return dayOf(new Date(Date.UTC(year, month, Math.min(date, last))));
}

/** Cuándo toca la siguiente vez; `null` si el pago era de una sola vez. */
export function nextRun(every: SchedulePeriod, day: string): string | null {
  if (every === 'una-vez') return null;
  return every === 'semanal' ? addDays(day, 7) : nextMonth(day);
}

/**
 * Pagos programados (BAN-40): a otra persona, con fecha futura o cada semana o mes. Se cobran con
 * el mismo pago entre personas de siempre, así que valen sus reglas (saldo, bloqueos). Si un cobro
 * no se puede hacer, se marca y se pasa a la siguiente fecha: nunca se cobran dos de golpe.
 */
export class ScheduledPaymentService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly payments: PaymentService,
  ) {}

  async list(ownerId: string): Promise<ScheduledPayment[]> {
    const rows = await this.ctx.db
      .select()
      .from(scheduledPayments)
      .where(and(eq(scheduledPayments.ownerId, ownerId), isNull(scheduledPayments.endedAt)))
      .orderBy(asc(scheduledPayments.nextOn));
    const people = await this.ctx.identity.profiles(rows.map((row) => row.payeeId));
    const personOf = new Map(people.map((person) => [person.accountId, person]));
    return rows.map((row) => ({
      id: row.id,
      person: personOf.get(row.payeeId) ?? null,
      amountCents: row.amountCents,
      concept: row.concept,
      every: row.every,
      nextOn: row.nextOn,
      lastFailed: row.lastFailed,
    }));
  }

  async create(ownerId: string, input: ScheduledPaymentCreate): Promise<ScheduledPayment> {
    // Las mismas comprobaciones que al pagar: cuenta propia, cuenta de destino y sin bloqueo.
    await this.payments.parties(ownerId, input.to);
    const now = this.ctx.clock.now();
    const today = dayOf(now);
    if (input.startsOn <= today || input.startsOn > addDays(today, SCHEDULE_AHEAD_DAYS)) {
      throw new LumenError('VALIDATION_FAILED');
    }
    const [{ total } = { total: 0 }] = await this.ctx.db
      .select({ total: count() })
      .from(scheduledPayments)
      .where(and(eq(scheduledPayments.ownerId, ownerId), isNull(scheduledPayments.endedAt)));
    if (total >= SCHEDULED_PAYMENTS_MAX) throw new LumenError('CONFLICT');
    const id = uuidv7();
    await this.ctx.db.insert(scheduledPayments).values({
      id,
      ownerId,
      payeeId: input.to,
      amountCents: input.amountCents,
      concept: input.concept,
      every: input.every,
      nextOn: input.startsOn,
      runKey: uuidv7(),
      createdAt: now,
    });
    return (await this.list(ownerId)).find((item) => item.id === id)!;
  }

  /** Cancelar uno ajeno o ya terminado no hace nada. */
  async cancel(ownerId: string, id: string): Promise<void> {
    await this.ctx.db
      .update(scheduledPayments)
      .set({ endedAt: this.ctx.clock.now() })
      .where(and(eq(scheduledPayments.id, id), eq(scheduledPayments.ownerId, ownerId)));
  }

  /** Cobra los que vencen hoy o antes. Lo llama el servidor cada hora; devuelve cuántos pagó. */
  async runDue(): Promise<number> {
    const now = this.ctx.clock.now();
    const due = await this.ctx.db
      .select()
      .from(scheduledPayments)
      .where(and(isNull(scheduledPayments.endedAt), lte(scheduledPayments.nextOn, dayOf(now))))
      .orderBy(asc(scheduledPayments.nextOn))
      .limit(RUN_BATCH);
    let paid = 0;
    for (const row of due) paid += (await this.run(row, now)) ? 1 : 0;
    return paid;
  }

  private async run(row: ScheduledRow, now: Date): Promise<boolean> {
    const paid = await this.payments
      .pay(row.ownerId, {
        to: row.payeeId,
        amountCents: row.amountCents,
        concept: row.concept,
        idempotencyKey: row.runKey,
      })
      .then(
        () => true,
        (error: unknown) => {
          // Sin saldo, sin cuenta de destino o con bloqueo: se anota. Lo demás es un fallo nuestro.
          if (error instanceof LumenError) return false;
          throw error;
        },
      );
    // Si el servidor ha estado parado semanas, se paga una vez: las fechas ya pasadas se saltan.
    let next = nextRun(row.every, row.nextOn);
    while (next && next <= dayOf(now)) next = nextRun(row.every, next);
    await this.ctx.db
      .update(scheduledPayments)
      .set({
        lastFailed: !paid,
        runKey: uuidv7(),
        ...(next ? { nextOn: next } : { endedAt: now }),
      })
      .where(eq(scheduledPayments.id, row.id));
    return paid;
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(scheduledPayments)
      .set({ endedAt: this.ctx.clock.now(), concept: '' })
      .where(and(eq(scheduledPayments.ownerId, ownerId), isNull(scheduledPayments.endedAt)));
  }
}
