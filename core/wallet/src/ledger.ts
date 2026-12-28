import { LumenError, SPENDING_LIMITS, type Allowance, type TopupSource } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { idFrom } from './calendar';
import type { WalletContext, WalletDb, WalletTx } from './context';
import { OUTFLOWS, SCHEDULED_ORIGIN, SuspiciousPayment, type FraudGuard } from './fraud';
import { accounts, entries, transfers, type TransferKind } from './schema';

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;

export type AccountRow = typeof accounts.$inferSelect;
export type TransferRow = typeof transfers.$inferSelect;

export interface Posting {
  kind: TransferKind;
  /** Titular que ordena la operación; con `idempotencyKey` identifica el asiento. */
  initiatorId: string;
  idempotencyKey: string;
  debit: AccountRow;
  credit: AccountRow;
  amountCents: number;
  /** Lo que cuenta para el cashback, si no es todo. */
  rewardCents?: number;
  concept: string;
  /** De qué sale la operación, puesto por el servidor (ver `transfers.origin`). */
  origin?: string;
  /** Destino de una transferencia a otro banco: su IBAN. */
  iban?: string;
  source?: TopupSource;
  /** Tarjeta con la que se paga, en las compras. */
  cardId?: string;
  /** Cobro que se devuelve, en los reembolsos. */
  refundOf?: string;
  /** Una cuenta del sistema que aquí no puede quedar en negativo (liquidaciones). */
  covered?: boolean;
}

/** Devolución de un cobro o de un recibo a la cuenta de la que salió. */
export interface Refund {
  /** El cargo que se devuelve y de qué tipo tiene que ser. */
  chargeId: string;
  kind: 'compra' | 'recibo';
  idempotencyKey: string;
  /** Cuenta que pagó y a la que vuelve el dinero. */
  account: AccountRow;
  from: AccountRow;
  /** A dónde va si esa cuenta ya está cerrada; sin ella, no se devuelve. */
  unclaimed?: AccountRow;
  /** Sin importe se devuelve el cargo entero. */
  amountCents?: number;
  /** Lo que deja de contar para el cashback; sin él, lo que contó el cargo. */
  rewardCents?: number;
}

/** Interbloqueo o choque entre transacciones: la base deshace una, que se puede repetir. */
const RETRYABLE = ['40P01', '40001'];
const RUN_ATTEMPTS = 3;
const isRetryable = (error: unknown): boolean =>
  error instanceof Error &&
  (RETRYABLE.includes((error as { code?: string }).code ?? '') || isRetryable(error.cause));

/** Operaciones cuyo concepto teclea quien las hace: cambiarlo es hacer otra operación. */
const TYPED_CONCEPT: readonly TransferKind[] = ['pago', 'tarjeta', 'recibo'];

const leaves = (kind: TransferKind) => (OUTFLOWS as TransferKind[]).includes(kind);

const sameOperation = (row: TransferRow, p: Posting) =>
  row.kind === p.kind &&
  row.debitAccountId === p.debit.id &&
  row.creditAccountId === p.credit.id &&
  row.amountCents === p.amountCents &&
  row.origin === (p.origin ?? null) &&
  row.cardId === (p.cardId ?? null) &&
  row.refundOf === (p.refundOf ?? null) &&
  (row.concept === p.concept || !!p.origin || !TYPED_CONCEPT.includes(p.kind));

/**
 * Libro contable de doble entrada (BAN-02). Cada asiento son dos apuntes que suman cero y, una vez
 * escrito, no se toca: lo garantizan también los disparadores de la base de datos. Un error se
 * corrige con otro asiento.
 */
export class Ledger {
  constructor(
    private readonly ctx: WalletContext,
    private readonly fraud: FraudGuard,
  ) {}

  /**
   * Abre la transacción de una operación con dinero. Si la regla de fraude la corta, no queda nada
   * de ella salvo la parada de los envíos, que se apunta aparte. `work` puede repetirse si la base
   * deshace la transacción por un choque con otra: solo toca la base.
   */
  async run<T>(work: (tx: WalletTx) => Promise<T>, attempts = RUN_ATTEMPTS): Promise<T> {
    try {
      return await this.ctx.db.transaction(work);
    } catch (error) {
      if (attempts > 1 && isRetryable(error)) return this.run(work, attempts - 1);
      if (error instanceof SuspiciousPayment) await this.fraud.hold(error.ownerId);
      throw error;
    }
  }

  /** Saldo de una cuenta: la suma de sus apuntes, opcionalmente desde una fecha. */
  async balance(accountId: string, db: WalletDb | WalletTx = this.ctx.db, since?: Date) {
    const [row] = await db
      .select({ total: sql<string>`coalesce(sum(${entries.amountCents}), 0)` })
      .from(entries)
      .where(
        and(eq(entries.accountId, accountId), since ? gte(entries.createdAt, since) : undefined),
      );
    return Number(row?.total ?? 0);
  }

  /**
   * Topes de salida (SEG-72): lo enviado a otras personas y a otros bancos y lo pagado en otros
   * pilares (sin lo devuelto) en las últimas 24 horas y en los últimos 30 días, más este importe,
   * no puede pasar del tope. Frena vaciar una cuenta de golpe con una sesión robada, también
   * comprando en el negocio de un cómplice (R5B-01). Se mira con la cuenta ya bloqueada, así que varios
   * envíos a la vez no se cuelan (SEG-89), y aquí, para que ningún camino se lo salte (SEG-90).
   */
  private async assertWithinLimits(tx: WalletTx, posting: Posting): Promise<void> {
    const { leftCents } = await this.allowance(posting.debit.id, tx);
    if (posting.amountCents > leftCents) throw new LumenError('SPENDING_LIMIT');
  }

  /**
   * Las nóminas tienen su propio tope en 24 horas: sin él, una sesión robada vaciaría la cuenta de
   * una empresa pagando turnos a un cómplice.
   */
  private async assertPayroll(tx: WalletTx, { debit, amountCents }: Posting): Promise<void> {
    const { payrollCents } = this.ctx.limits ?? SPENDING_LIMITS;
    const dayStart = idFrom(new Date(this.ctx.clock.now().getTime() - DAY_MS));
    const [paid] = await tx
      .select({ total: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
      .from(transfers)
      .where(
        and(
          eq(transfers.debitAccountId, debit.id),
          eq(transfers.kind, 'nomina'),
          gte(transfers.id, dayStart),
        ),
      );
    if (Number(paid!.total) + amountCents > payrollCents) throw new LumenError('PAYROLL_LIMIT');
  }

  /**
   * Lo que una cuenta puede enviar ahora sin pasar de los topes y, si ya ha enviado algo, desde cuándo
   * podrá enviar más: cuando deje de contar el envío más antiguo del tope que aprieta.
   */
  async allowance(accountId: string, db: WalletDb | WalletTx = this.ctx.db): Promise<Allowance> {
    const { dailyCents, monthlyCents } = this.ctx.limits ?? SPENDING_LIMITS;
    const now = this.ctx.clock.now().getTime();
    const refund = alias(transfers, 'refund');
    const refunds = db
      .select({ cents: sql<string>`sum(${refund.amountCents})`.as('cents') })
      .from(refund)
      .where(eq(refund.refundOf, transfers.id))
      .as('refunds');
    const dayStart = idFrom(new Date(now - DAY_MS));
    const kept = sql`${transfers.amountCents} - coalesce(${refunds.cents}, 0)`;
    const isToday = sql`${transfers.id} >= ${dayStart}`;
    const [sent] = await db
      .select({
        month: sql<string>`coalesce(sum(${kept}), 0)`,
        monthFirst: sql<string | null>`min(${transfers.createdAt}) filter (where ${kept} > 0)`,
        day: sql<string>`coalesce(sum(${kept}) filter (where ${isToday}), 0)`,
        dayFirst: sql<
          string | null
        >`min(${transfers.createdAt}) filter (where ${kept} > 0 and ${isToday})`,
      })
      .from(transfers)
      .leftJoinLateral(refunds, sql`true`)
      .where(
        and(
          eq(transfers.debitAccountId, accountId),
          inArray(transfers.kind, OUTFLOWS),
          gte(transfers.id, idFrom(new Date(now - MONTH_MS))),
        ),
      );
    const { day, dayFirst, month, monthFirst } = sent!;
    const dayLeft = dailyCents - Number(day);
    const monthLeft = monthlyCents - Number(month);
    const [left, first, window] =
      monthLeft < dayLeft ? [monthLeft, monthFirst, MONTH_MS] : [dayLeft, dayFirst, DAY_MS];
    return {
      leftCents: Math.max(0, left),
      moreAt: first && new Date(Date.parse(first) + window).toISOString(),
    };
  }

  /**
   * Bloquea las cuentas que pueden quedarse sin saldo o cerrarse, siempre en el mismo orden, para
   * que dos operaciones a la vez no gasten el mismo dinero ni se esperen la una a la otra. Las
   * cuentas del sistema las tocan todos los cobros: solo se bloquea `comercios` cuando paga.
   * Devuelve si las dos siguen abiertas.
   */
  private async lock(
    tx: WalletTx,
    { debit, credit, covered }: Pick<Posting, 'debit' | 'credit' | 'covered'>,
  ): Promise<boolean> {
    const ids = [debit, credit]
      .filter((account) => account.system === null || (covered && account.id === debit.id))
      .map((account) => account.id);
    const rows = await tx
      .select({ closedAt: accounts.closedAt })
      .from(accounts)
      .where(inArray(accounts.id, ids))
      .orderBy(asc(accounts.id))
      .for('no key update');
    return rows.length === ids.length && rows.every((row) => row.closedAt === null);
  }

  /** Reglas de lo que una persona manda: envíos parados, destinos nuevos y topes. */
  private async assertSendable(tx: WalletTx, posting: Posting): Promise<void> {
    const { debit, credit, kind, origin, iban } = posting;
    const ownerId = debit.ownerId!;
    if (kind === 'nomina' || kind === 'compra' || origin?.startsWith(SCHEDULED_ORIGIN)) {
      // Una nómina, una compra o un pago ya programado no son un destino nuevo recién tecleado.
      await this.fraud.assertFree(ownerId, tx);
    } else {
      await this.fraud.screen(tx, { ownerId, accountId: debit.id, payee: iban ?? credit.id });
    }
    await (kind === 'nomina'
      ? this.assertPayroll(tx, posting)
      : this.assertWithinLimits(tx, posting));
  }

  /** El asiento que una persona ya escribió con esa clave de operación, si lo hay. */
  async find(initiatorId: string, idempotencyKey: string, db: WalletDb | WalletTx = this.ctx.db) {
    const [row] = await db
      .select()
      .from(transfers)
      .where(
        and(eq(transfers.initiatorId, initiatorId), eq(transfers.idempotencyKey, idempotencyKey)),
      );
    return row ?? null;
  }

  /** El cargo que devuelve un reembolso; `null` si no lo es. */
  async chargeOf(movementId: string): Promise<string | null> {
    const [row] = await this.ctx.db
      .select({ refundOf: transfers.refundOf })
      .from(transfers)
      .where(eq(transfers.id, movementId));
    return row?.refundOf ?? null;
  }

  /**
   * Lo que tiene que cumplirse siempre: todo suma cero y nadie, ni una hucha, está en negativo. Da
   * además lo que hay en `comercios`, para compararlo con lo que los pilares dicen tener pendiente.
   */
  async audit(): Promise<{ sumCents: number; overdrawn: number; merchantCents: number }> {
    const totals = this.ctx.db
      .select({
        accountId: entries.accountId,
        cents: sql<string>`sum(${entries.amountCents})`.as('cents'),
      })
      .from(entries)
      .groupBy(entries.accountId)
      .as('totals');
    const [row] = await this.ctx.db
      .select({
        sum: sql<string>`coalesce(sum(${totals.cents}), 0)`,
        overdrawn: sql<string>`count(*) filter (where ${accounts.system} is null and ${totals.cents} < 0)`,
        merchants: sql<string>`coalesce(sum(${totals.cents}) filter (where ${accounts.system} = 'comercios'), 0)`,
      })
      .from(totals)
      .innerJoin(accounts, eq(accounts.id, totals.accountId));
    return {
      sumCents: Number(row!.sum),
      overdrawn: Number(row!.overdrawn),
      merchantCents: Number(row!.merchants),
    };
  }

  /** Lo ya devuelto de un cargo. */
  async refundedCents(chargeId: string, db: WalletDb | WalletTx = this.ctx.db): Promise<number> {
    const [row] = await db
      .select({ total: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
      .from(transfers)
      .where(eq(transfers.refundOf, chargeId));
    return Number(row!.total);
  }

  /**
   * Devuelve un cargo, entero o en parte, y nunca más de lo que se cobró. La cuenta se bloquea lo
   * primero: así las devoluciones y el cashback de una persona van en fila y ninguna suma de más.
   */
  async refund(tx: WalletTx, refund: Refund): Promise<TransferRow> {
    const { chargeId, account, from, unclaimed, idempotencyKey } = refund;
    const open = await this.lock(tx, { debit: from, credit: account });
    const [charge] = await tx
      .select()
      .from(transfers)
      .where(
        and(
          eq(transfers.id, chargeId),
          eq(transfers.kind, refund.kind),
          eq(transfers.debitAccountId, account.id),
        ),
      );
    if (!charge) throw new LumenError('NOT_FOUND');
    const amountCents = refund.amountCents ?? charge.amountCents;
    const done = await this.find(account.ownerId!, idempotencyKey, tx);
    if (done) {
      if (done.refundOf === charge.id && done.amountCents === amountCents) return done;
      throw new LumenError('CONFLICT');
    }
    const refunded = await this.refundedCents(charge.id, tx);
    if (refunded + amountCents > charge.amountCents) throw new LumenError('CONFLICT');
    return this.post(tx, {
      kind: 'reembolso',
      initiatorId: account.ownerId!,
      idempotencyKey,
      debit: from,
      credit: open || !unclaimed ? account : unclaimed,
      amountCents,
      // Un cobro que contó entero se devuelve entero.
      rewardCents:
        charge.rewardCents === null ? undefined : (refund.rewardCents ?? charge.rewardCents),
      concept: charge.concept,
      refundOf: charge.id,
    });
  }

  /**
   * Escribe un asiento dentro de la transacción de quien llama. Es idempotente: la misma clave con
   * la misma operación devuelve el asiento que ya había; con otra operación, se rechaza. Las cuentas
   * de usuario no pueden quedar en negativo.
   */
  async post(tx: WalletTx, posting: Posting): Promise<TransferRow> {
    if (!Number.isSafeInteger(posting.amountCents) || posting.amountCents <= 0) {
      throw new LumenError('VALIDATION_FAILED');
    }
    const open = await this.lock(tx, posting);
    const existing = await this.find(posting.initiatorId, posting.idempotencyKey, tx);
    if (existing) {
      if (sameOperation(existing, posting)) return existing;
      throw new LumenError('CONFLICT');
    }
    if (posting.kind === 'nomina') {
      // La clave es de cada pagador; el turno, de toda la empresa: si ya lo pagó otra persona del
      // equipo, es ese pago. Con la cuenta de quien cobra bloqueada, dos a la vez van en fila.
      const [paid] = await tx
        .select()
        .from(transfers)
        .where(
          and(
            eq(transfers.creditAccountId, posting.credit.id),
            eq(transfers.kind, 'nomina'),
            eq(transfers.origin, posting.origin!),
          ),
        );
      if (paid) return paid;
    }
    if (!open) throw new LumenError('NOT_FOUND');
    if (posting.kind === 'nomina' || leaves(posting.kind)) {
      await this.assertSendable(tx, posting);
    }
    const mayOverdraw = posting.debit.system !== null && !posting.covered;
    if (!mayOverdraw && (await this.balance(posting.debit.id, tx)) < posting.amountCents) {
      // En una liquidación, el descuadre es nuestro y no de quien cobra (EST-42).
      throw new LumenError(posting.covered ? 'CONFLICT' : 'INSUFFICIENT_FUNDS');
    }
    const { transferRef } = await this.ctx.bank.transfer({
      fromRef: posting.debit.providerRef,
      toRef: posting.credit.providerRef,
      amountCents: posting.amountCents,
      idempotencyKey: posting.idempotencyKey,
    });
    const createdAt = this.ctx.clock.now();
    const [row] = await tx
      .insert(transfers)
      .values({
        id: uuidv7(createdAt.getTime()),
        kind: posting.kind,
        initiatorId: posting.initiatorId,
        idempotencyKey: posting.idempotencyKey,
        debitAccountId: posting.debit.id,
        creditAccountId: posting.credit.id,
        amountCents: posting.amountCents,
        rewardCents: posting.rewardCents ?? null,
        concept: posting.concept,
        source: posting.source ?? null,
        cardId: posting.cardId ?? null,
        refundOf: posting.refundOf ?? null,
        origin: posting.origin ?? null,
        providerRef: transferRef,
        createdAt,
      })
      .returning();
    await tx.insert(entries).values([
      {
        transferId: row!.id,
        accountId: posting.debit.id,
        amountCents: -posting.amountCents,
        createdAt,
      },
      {
        transferId: row!.id,
        accountId: posting.credit.id,
        amountCents: posting.amountCents,
        createdAt,
      },
    ]);
    return row!;
  }
}
