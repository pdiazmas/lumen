import {
  LumenError,
  type ErrorCode,
  SCHEDULED_PAYMENTS_MAX,
  SCHEDULE_AHEAD_DAYS,
  type SchedulePeriod,
  type ScheduledPayment,
  type ScheduledPaymentCreate,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, eq, gt, gte, isNull, lte, or } from 'drizzle-orm';
import type { AccountService } from './accounts';
import { addDays, dayOf, nextMonthDay } from './calendar';
import type { WalletContext } from './context';
import { SCHEDULED_ORIGIN, type FraudGuard } from './fraud';
import type { Ledger } from './ledger';
import type { PaymentService } from './payments';
import { scheduledPayments } from './schema';

type ScheduledRow = typeof scheduledPayments.$inferSelect;

const DAY_MS = 24 * 3600_000;
/** Pagos vencidos que se leen de una vez; la pasada sigue hasta acabar con todos. */
const RUN_BATCH = 200;
/** Días más allá de su fecha en los que se reintenta un pago que falló por algo pasajero. */
const RETRY_DAYS = 1;
/** Días que se sigue viendo un pago de una sola vez que no se pudo hacer. */
const FAILED_SHOWN_DAYS = 30;
/** Lo que se puede arreglar en unas horas: recargar, esperar al tope o decir «he sido yo». */
const TEMPORARY: readonly ErrorCode[] = ['INSUFFICIENT_FUNDS', 'SPENDING_LIMIT', 'PAYMENTS_HELD'];

/** Cuándo toca la siguiente vez; `null` si el pago era de una sola vez. */
export function nextRun(every: SchedulePeriod, day: string, anchorDay: number): string | null {
  if (every === 'una-vez') return null;
  return every === 'semanal' ? addDays(day, 7) : nextMonthDay(day, anchorDay);
}

/** La primera fecha que toca después de hoy: tras una parada larga no se cobran varias seguidas. */
function nextAfter(row: ScheduledRow, today: string): string | null {
  let next = nextRun(row.every, row.nextOn, row.anchorDay);
  while (next && next <= today) next = nextRun(row.every, next, row.anchorDay);
  return next;
}

/**
 * Pagos programados (BAN-40): a otra persona, con fecha futura o cada semana o mes. Se cobran con
 * el mismo pago entre personas de siempre, así que valen sus reglas (saldo, topes, bloqueos). Si
 * falla por algo pasajero se reintenta cada hora hasta el día siguiente; si no, se avisa y se pasa a
 * la siguiente fecha.
 */
export class ScheduledPaymentService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly fraud: FraudGuard,
    private readonly payments: PaymentService,
  ) {}

  /** Los que siguen en marcha y los de una sola vez que fallaron hace poco. */
  private visible(ownerId: string) {
    const recently = new Date(this.ctx.clock.now().getTime() - FAILED_SHOWN_DAYS * DAY_MS);
    return and(
      eq(scheduledPayments.ownerId, ownerId),
      or(isNull(scheduledPayments.endedAt), gte(scheduledPayments.failedAt, recently)),
    );
  }

  /** Los últimos intentos fallidos, para el centro de avisos. */
  async failures(ownerId: string, since: Date) {
    const rows = await this.ctx.db
      .select()
      .from(scheduledPayments)
      .where(and(eq(scheduledPayments.ownerId, ownerId), gte(scheduledPayments.failedAt, since)));
    return rows.map(({ id, nextOn, amountCents, failedAt }) => ({
      id,
      nextOn,
      amountCents,
      failedAt: failedAt!,
    }));
  }

  async list(ownerId: string): Promise<ScheduledPayment[]> {
    const rows = await this.ctx.db
      .select()
      .from(scheduledPayments)
      .where(this.visible(ownerId))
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
      lastFailed: row.failedAt !== null,
    }));
  }

  async create(ownerId: string, input: ScheduledPaymentCreate): Promise<ScheduledPayment> {
    // Las mismas comprobaciones que al pagar: cuenta propia, cuenta de destino y sin bloqueo.
    const { from, to } = await this.payments.parties(ownerId, input.to);
    const now = this.ctx.clock.now();
    const today = dayOf(now);
    if (input.startsOn <= today || input.startsOn > addDays(today, SCHEDULE_AHEAD_DAYS)) {
      throw new LumenError('VALIDATION_FAILED');
    }
    const id = uuidv7();
    await this.ledger.run(async (tx) => {
      await this.accounts.lock(tx, ownerId);
      const [{ total } = { total: 0 }] = await tx
        .select({ total: count() })
        .from(scheduledPayments)
        .where(and(eq(scheduledPayments.ownerId, ownerId), isNull(scheduledPayments.endedAt)));
      if (total >= SCHEDULED_PAYMENTS_MAX) throw new LumenError('CONFLICT');
      // Programar para mañana a varios destinos nuevos es lo mismo que pagarles hoy (BAN-32).
      await this.fraud.screen(tx, { ownerId, accountId: from.id, payee: to.id });
      await tx.insert(scheduledPayments).values({
        id,
        ownerId,
        payeeId: input.to,
        amountCents: input.amountCents,
        concept: input.concept,
        every: input.every,
        nextOn: input.startsOn,
        anchorDay: Number(input.startsOn.slice(8)),
        runKey: uuidv7(),
        createdAt: now,
      });
    });
    return (await this.list(ownerId)).find((item) => item.id === id)!;
  }

  /** Cancela uno en marcha o quita de la lista uno que falló. Uno ajeno no cambia. */
  async cancel(ownerId: string, id: string): Promise<void> {
    await this.ctx.db
      .update(scheduledPayments)
      .set({ endedAt: this.ctx.clock.now(), failedAt: null })
      .where(and(eq(scheduledPayments.id, id), eq(scheduledPayments.ownerId, ownerId)));
  }

  private due(today: string) {
    return and(isNull(scheduledPayments.endedAt), lte(scheduledPayments.nextOn, today));
  }

  /**
   * Cobra los que vencen hoy o antes. Lo llama el servidor cada hora; devuelve cuántos pagó. Si uno
   * da un fallo nuestro, los demás se cobran igual y el fallo sale al final.
   */
  async runDue(): Promise<number> {
    const now = this.ctx.clock.now();
    const today = dayOf(now);
    const errors: unknown[] = [];
    let paid = 0;
    let after: string | undefined;
    do {
      const batch = await this.ctx.db
        .select({ id: scheduledPayments.id })
        .from(scheduledPayments)
        .where(and(this.due(today), after ? gt(scheduledPayments.id, after) : undefined))
        .orderBy(asc(scheduledPayments.id))
        .limit(RUN_BATCH);
      for (const { id } of batch) {
        try {
          if (await this.runOne(id, now, today)) paid++;
        } catch (error) {
          errors.push(error);
        }
      }
      after = batch.length === RUN_BATCH ? batch.at(-1)!.id : undefined;
    } while (after);
    if (errors.length)
      throw new AggregateError(errors, 'Pagos programados que no se han intentado');
    return paid;
  }

  private async runOne(id: string, now: Date, today: string): Promise<boolean> {
    // Se lee otra vez: ha podido cancelarse mientras se cobraban los anteriores.
    const mine = and(eq(scheduledPayments.id, id), this.due(today));
    const [row] = await this.ctx.db.select().from(scheduledPayments).where(mine);
    if (!row) return false;
    const failure = await this.attempt(row);
    if (failure && TEMPORARY.includes(failure) && today <= addDays(row.nextOn, RETRY_DAYS)) {
      // La clave se mantiene: es el mismo pago, que se vuelve a intentar en la próxima pasada.
      await this.ctx.db
        .update(scheduledPayments)
        .set({ failedAt: row.failedAt ?? now })
        .where(mine);
      return false;
    }
    const next = nextAfter(row, today);
    await this.ctx.db
      .update(scheduledPayments)
      .set({
        failedAt: failure ? (row.failedAt ?? now) : null,
        runKey: uuidv7(),
        ...(next ? { nextOn: next } : { endedAt: now }),
      })
      .where(mine);
    return !failure;
  }

  /** Intenta el pago; devuelve por qué no se puede hacer. Lo que no sea una regla es un fallo nuestro. */
  private async attempt(row: ScheduledRow): Promise<ErrorCode | null> {
    const payment = {
      to: row.payeeId,
      amountCents: row.amountCents,
      concept: row.concept,
      idempotencyKey: row.runKey,
    };
    try {
      await this.payments.pay(row.ownerId, payment, { origin: `${SCHEDULED_ORIGIN}${row.id}` });
      return null;
    } catch (error) {
      if (error instanceof LumenError) return error.code;
      throw error;
    }
  }

  /** Baja de la cuenta: se paran todos y pierden el concepto, también los ya terminados. */
  async purge(ownerId: string): Promise<void> {
    const mine = eq(scheduledPayments.ownerId, ownerId);
    await this.ctx.db
      .update(scheduledPayments)
      .set({ endedAt: this.ctx.clock.now() })
      .where(and(mine, isNull(scheduledPayments.endedAt)));
    await this.ctx.db.update(scheduledPayments).set({ concept: '' }).where(mine);
  }
}
