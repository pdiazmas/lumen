import {
  LumenError,
  type ProviderPage,
  type CardSessionCreate,
  type MerchantCharge,
  type MerchantPayout,
  type MerchantRefund,
  type ProviderReturn,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, isNull, lt } from 'drizzle-orm';
import type { TiendaDb, TiendaTx, TiendaWallet } from './context';
import { cardPayments, sellerAccounts } from './schema';

/** Cómo va una página de pago: sin terminar, con el dinero reservado, cobrada o ya inservible. */
export type CardState =
  | { status: 'abierta'; url: string }
  | { status: 'autorizada'; intentRef: string }
  | { status: 'cobrada'; chargeRef: string }
  | { status: 'cerrada' };

/**
 * Quien cobra con tarjeta y paga a quien vende. Toda operación con `key` se puede repetir sin que se
 * haga dos veces.
 */
export interface CardProcessor {
  /** Abre la página donde se autoriza el pago, sin cobrarlo todavía. */
  open(input: {
    paymentId: string;
    amountCents: number;
    back: ProviderReturn;
  }): Promise<{ sessionRef: string } & ProviderPage>;
  look(sessionRef: string): Promise<CardState>;
  /** Cobra lo autorizado y da el cobro. */
  capture(intentRef: string): Promise<string>;
  /** Suelta lo autorizado o cierra la página. No toca lo ya cobrado. */
  release(sessionRef: string): Promise<void>;
  refund(input: { chargeRef: string; amountCents: number; key: string }): Promise<void>;
  transfer(input: {
    chargeRef: string;
    accountRef: string;
    amountCents: number;
    key: string;
  }): Promise<void>;
  createAccount(input: { ownerId: string; email: string }): Promise<string>;
  /** La página donde quien vende da sus datos. */
  accountUrl(accountRef: string, back: ProviderReturn): Promise<string | null>;
  /** Si ya puede recibir dinero. */
  isReady(accountRef: string): Promise<boolean>;
}

/** Lo que se espera a quien está pagando antes de soltarle el dinero reservado. */
const RELEASE_MS = 60 * 60_000;

const isPayment = (buyerId: string, key: string) =>
  and(eq(cardPayments.buyerId, buyerId), eq(cardPayments.idempotencyKey, key));

type PaymentRow = typeof cardPayments.$inferSelect;

/**
 * Cobros con tarjeta de la edición sin Banco (D-297). Primero se autoriza en la página del proveedor
 * y solo se cobra al hacer la compra: si se agota o se deja a medias, no hay nada que devolver.
 */
export class CardPayments implements TiendaWallet {
  constructor(
    private readonly db: TiendaDb,
    private readonly processor: CardProcessor,
    private readonly clock: { now(): Date },
  ) {}

  /** La página de pago de una compra. Con la misma clave se sigue donde se dejó. */
  async open(
    buyerId: string,
    { idempotencyKey, amountCents, back }: CardSessionCreate,
  ): Promise<ProviderPage> {
    await this.db
      .insert(cardPayments)
      .values({
        id: uuidv7(),
        buyerId,
        idempotencyKey,
        amountCents,
        openedAt: this.clock.now(),
      })
      .onConflictDoNothing();
    return this.locked(buyerId, idempotencyKey, async (tx, row) => {
      if (row.amountCents !== amountCents) throw new LumenError('CONFLICT');
      if (row.chargeRef) return { url: null };
      if (row.sessionRef) {
        const state = await this.processor.look(row.sessionRef);
        if (state.status === 'abierta') return { url: state.url };
        if (state.status !== 'cerrada') return { url: null };
      }
      const { sessionRef, url } = await this.processor.open({
        paymentId: row.id,
        amountCents,
        back,
      });
      await tx
        .update(cardPayments)
        .set({ sessionRef, openedAt: this.clock.now() })
        .where(eq(cardPayments.id, row.id));
      return { url };
    });
  }

  async charge(buyerId: string, { idempotencyKey, amountCents }: MerchantCharge) {
    return this.locked(buyerId, idempotencyKey, async (tx, row) => {
      if (row.amountCents !== amountCents) throw new LumenError('CONFLICT');
      if (row.chargeRef) return { id: row.id };
      const state = row.sessionRef ? await this.processor.look(row.sessionRef) : null;
      if (state?.status !== 'autorizada' && state?.status !== 'cobrada')
        throw new LumenError('CARD_DECLINED');
      const chargeRef =
        state.status === 'cobrada'
          ? state.chargeRef
          : await this.processor.capture(state.intentRef);
      await tx.update(cardPayments).set({ chargeRef }).where(eq(cardPayments.id, row.id));
      return { id: row.id };
    });
  }

  /** Se pregunta al proveedor si aquí no consta: pudo cobrarse y no llegar la respuesta. */
  async findCharge(buyerId: string, idempotencyKey: string) {
    const [row] = await this.db
      .select()
      .from(cardPayments)
      .where(isPayment(buyerId, idempotencyKey));
    if (!row?.sessionRef) return null;
    if (!row.chargeRef) {
      const state = await this.processor.look(row.sessionRef);
      if (state.status !== 'cobrada') return null;
      await this.db
        .update(cardPayments)
        .set({ chargeRef: state.chargeRef })
        .where(eq(cardPayments.id, row.id));
    }
    return { id: row.id, amountCents: row.amountCents };
  }

  async refund(_buyerId: string, { movementId, amountCents, idempotencyKey: key }: MerchantRefund) {
    await this.processor.refund({
      chargeRef: await this.chargeOf(movementId),
      amountCents,
      key,
    });
    return { id: key };
  }

  async payout(
    sellerId: string,
    { paymentId, amountCents, idempotencyKey: key }: MerchantPayout & { paymentId: string },
    tx: TiendaTx,
  ) {
    const accountRef = await this.readyAccount(sellerId, tx);
    if (!accountRef) return null;
    const chargeRef = await this.chargeOf(paymentId, tx);
    await this.processor.transfer({ chargeRef, accountRef, amountCents, key });
    return { id: key };
  }

  /** Suelta lo que se autorizó o se dejó a medias y no acabó en compra. */
  async release(): Promise<void> {
    const before = new Date(this.clock.now().getTime() - RELEASE_MS);
    const open = await this.db
      .select()
      .from(cardPayments)
      .where(and(isNull(cardPayments.chargeRef), lt(cardPayments.openedAt, before)));
    for (const { buyerId, idempotencyKey } of open) {
      await this.locked(buyerId, idempotencyKey, async (tx, row) => {
        // Mientras se esperaba la fila se ha comprado o se ha vuelto a la página.
        if (row.chargeRef || row.openedAt >= before) return;
        const state = row.sessionRef ? await this.processor.look(row.sessionRef) : null;
        if (state?.status === 'abierta' || state?.status === 'autorizada')
          await this.processor.release(row.sessionRef!);
        const same = eq(cardPayments.id, row.id);
        // Cobrado y sin anotar: queda anotado, y el repaso de las compras lo devuelve si toca.
        if (state?.status === 'cobrada')
          await tx.update(cardPayments).set({ chargeRef: state.chargeRef }).where(same);
        else await tx.delete(cardPayments).where(same);
      });
    }
  }

  /* ---------- Quien vende ---------- */

  /** La página donde quien vende dice quién es y en qué cuenta cobra. */
  async setUpPayouts(ownerId: string, email: string, back: ProviderReturn): Promise<ProviderPage> {
    let accountRef = (await this.accountOf(ownerId))?.accountRef;
    if (!accountRef) {
      // La misma persona da siempre la misma cuenta: pedirla dos veces a la vez no crea dos.
      accountRef = await this.processor.createAccount({ ownerId, email });
      await this.db
        .insert(sellerAccounts)
        .values({ ownerId, accountRef, createdAt: this.clock.now() })
        .onConflictDoNothing();
    }
    return { url: await this.processor.accountUrl(accountRef, back) };
  }

  /** Lo que ya constaba no se vuelve a preguntar: se comprueba antes de cada ingreso. */
  async canCollect(ownerId: string): Promise<boolean> {
    const account = await this.accountOf(ownerId);
    return !!account && (account.ready || !!(await this.readyAccount(ownerId)));
  }

  private async readyAccount(
    ownerId: string,
    db: TiendaDb | TiendaTx = this.db,
  ): Promise<string | null> {
    const account = await this.accountOf(ownerId, db);
    if (!account) return null;
    const ready = await this.processor.isReady(account.accountRef);
    if (ready !== account.ready)
      await db.update(sellerAccounts).set({ ready }).where(eq(sellerAccounts.ownerId, ownerId));
    return ready ? account.accountRef : null;
  }

  private async accountOf(ownerId: string, db: TiendaDb | TiendaTx = this.db) {
    const [row] = await db.select().from(sellerAccounts).where(eq(sellerAccounts.ownerId, ownerId));
    return row;
  }

  /* ---------- La fila de cada pago ---------- */

  /** Con la fila bloqueada: abrir, cobrar y soltar el mismo pago no se cruzan. */
  private locked<T>(
    buyerId: string,
    key: string,
    work: (tx: TiendaTx, row: PaymentRow) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(cardPayments)
        .where(isPayment(buyerId, key))
        .for('update');
      if (!row) throw new LumenError('CARD_DECLINED');
      return work(tx, row);
    });
  }

  private async chargeOf(id: string, db: TiendaDb | TiendaTx = this.db): Promise<string> {
    const [row] = await db.select().from(cardPayments).where(eq(cardPayments.id, id));
    if (!row?.chargeRef) throw new LumenError('NOT_FOUND');
    return row.chargeRef;
  }
}
