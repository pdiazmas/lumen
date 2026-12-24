import { LumenError, SPENDING_LIMITS, type MovementKind, type TopupSource } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { WalletContext, WalletDb, WalletTx } from './context';
import { accounts, entries, transfers } from './schema';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Lo que cuenta para los topes: dinero que sale hacia otra persona o hacia otro banco. */
const OUTGOING = new Set<MovementKind>(['pago', 'transferencia']);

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
  source?: TopupSource;
  /** Tarjeta con la que se paga, en las compras. */
  cardId?: string;
  /** Cobro que se devuelve, en los reembolsos. */
  refundOf?: string;
  /** Una cuenta del sistema que aquí no puede quedar en negativo (liquidaciones). */
  covered?: boolean;
}

const sameOperation = (row: TransferRow, p: Posting) =>
  row.kind === p.kind &&
  row.debitAccountId === p.debit.id &&
  row.creditAccountId === p.credit.id &&
  row.amountCents === p.amountCents;

/**
 * Libro contable de doble entrada (BAN-02). Cada asiento son dos apuntes que suman cero y, una vez
 * escrito, no se toca: lo garantizan también los disparadores de la base de datos. Un error se
 * corrige con otro asiento.
 */
export class Ledger {
  constructor(private readonly ctx: WalletContext) {}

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
    if (!OUTGOING.has(posting.kind)) return;
    const { dailyCents, monthlyCents } = this.ctx.limits ?? SPENDING_LIMITS;
    const now = this.ctx.clock.now().getTime();
    const sent = async (sinceMs: number) => {
      const [row] = await tx
        .select({ total: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
        .from(transfers)
        .where(
          and(
            eq(transfers.debitAccountId, posting.debit.id),
            inArray(transfers.kind, [...OUTGOING]),
            gte(transfers.createdAt, new Date(sinceMs)),
          ),
        );
      return Number(row?.total ?? 0);
    };
    const day = await sent(now - DAY_MS);
    const month = await sent(now - 30 * DAY_MS);
    if (day + posting.amountCents > dailyCents || month + posting.amountCents > monthlyCents)
      throw new LumenError('SPENDING_LIMIT');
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
    // Se bloquean las dos cuentas, siempre en el mismo orden, para que dos operaciones a la vez no
    // gasten el mismo saldo ni se esperen la una a la otra.
    await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(inArray(accounts.id, [posting.debit.id, posting.credit.id]))
      .orderBy(asc(accounts.id))
      .for('update');
    const existing = await this.find(posting.initiatorId, posting.idempotencyKey, tx);
    if (existing) {
      if (sameOperation(existing, posting)) return existing;
      throw new LumenError('CONFLICT');
    }
    const overdraftAllowed = posting.debit.system !== null;
    if (!overdraftAllowed && (await this.balance(posting.debit.id, tx)) < posting.amountCents) {
      throw new LumenError('INSUFFICIENT_FUNDS');
    }
    if (!overdraftAllowed) await this.assertWithinLimits(tx, posting);
    // Con la cuenta ya bloqueada: dos liquidaciones a la vez no sacan lo mismo (EST-42).
    if (posting.covered && (await this.balance(posting.debit.id, tx)) < posting.amountCents) {
      throw new LumenError('CONFLICT');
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
