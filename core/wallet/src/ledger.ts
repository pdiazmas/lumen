import { LumenError, SPENDING_LIMITS, type MovementKind, type TopupSource } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { idFrom } from './calendar';
import type { WalletContext, WalletDb, WalletTx } from './context';
import { SCHEDULED_ORIGIN, SENDINGS, SuspiciousPayment, type FraudGuard } from './fraud';
import { accounts, entries, transfers } from './schema';

const DAY_MS = 24 * 60 * 60 * 1000;

export type AccountRow = typeof accounts.$inferSelect;
export type TransferRow = typeof transfers.$inferSelect;

export interface Posting {
  kind: MovementKind;
  /** Titular que ordena la operación; con `idempotencyKey` identifica el asiento. */
  initiatorId: string;
  idempotencyKey: string;
  debit: AccountRow;
  credit: AccountRow;
  amountCents: number;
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

/** Operaciones cuyo concepto teclea quien las hace: cambiarlo es hacer otra operación. */
const TYPED_CONCEPT: readonly MovementKind[] = ['pago', 'tarjeta', 'recibo'];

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
   * de ella salvo la parada de los envíos, que se apunta aparte.
   */
  async run<T>(work: (tx: WalletTx) => Promise<T>): Promise<T> {
    try {
      return await this.ctx.db.transaction(work);
    } catch (error) {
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
   * Topes de envío (SEG-72): lo ya enviado a otras personas y a otros bancos en las últimas 24
   * horas y en los últimos 30 días, más este importe, no puede pasar del tope. Frena vaciar una
   * cuenta de golpe con una sesión robada. Se mira con la cuenta ya bloqueada, así que varios
   * envíos a la vez no se cuelan (SEG-89), y aquí, para que ningún camino se lo salte (SEG-90).
   */
  private async assertWithinLimits(tx: WalletTx, posting: Posting): Promise<void> {
    const { dailyCents, monthlyCents } = this.ctx.limits ?? SPENDING_LIMITS;
    const now = this.ctx.clock.now().getTime();
    const dayStart = idFrom(new Date(now - DAY_MS));
    const [sent] = await tx
      .select({
        month: sql<string>`coalesce(sum(${transfers.amountCents}), 0)`,
        day: sql<string>`coalesce(sum(${transfers.amountCents}) filter (where ${transfers.id} >= ${dayStart}), 0)`,
      })
      .from(transfers)
      .where(
        and(
          eq(transfers.debitAccountId, posting.debit.id),
          inArray(transfers.kind, SENDINGS),
          gte(transfers.id, idFrom(new Date(now - 30 * DAY_MS))),
        ),
      );
    if (
      Number(sent!.day) + posting.amountCents > dailyCents ||
      Number(sent!.month) + posting.amountCents > monthlyCents
    ) {
      throw new LumenError('SPENDING_LIMIT');
    }
  }

  /**
   * Bloquea las cuentas que pueden quedarse sin saldo o cerrarse, siempre en el mismo orden, para
   * que dos operaciones a la vez no gasten el mismo dinero ni se esperen la una a la otra. Las
   * cuentas del sistema las tocan todos los cobros: solo se bloquea `comercios` cuando paga.
   * Devuelve si las dos siguen abiertas.
   */
  private async lock(tx: WalletTx, { debit, credit, covered }: Posting): Promise<boolean> {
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
    if (kind === 'nomina' || origin?.startsWith(SCHEDULED_ORIGIN)) {
      // Una nómina o un pago ya programado no son un destino nuevo que se acaba de teclear.
      await this.fraud.assertFree(ownerId, tx);
    } else {
      await this.fraud.screen(tx, { ownerId, accountId: debit.id, payee: iban ?? credit.id });
    }
    if (kind !== 'nomina') await this.assertWithinLimits(tx, posting);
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
    if (!open) throw new LumenError('NOT_FOUND');
    if (posting.kind === 'nomina' || SENDINGS.includes(posting.kind)) {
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
