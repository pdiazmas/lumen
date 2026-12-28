import {
  CARD_LIMIT_DEFAULT_CENTS,
  DISPOSABLE_CARDS_MAX,
  LumenError,
  type Card,
  type CardCreate,
  type CardDecline,
  type CardDeclineReason,
  type CardDetails,
  type CardKind,
  type CardList,
  type CardPurchase,
  type CardStatus,
  type CardUpdate,
  type Movement,
  type PhysicalCardOrder,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import type { AccountService } from './accounts';
import { monthOf, monthRange, idFrom } from './calendar';
import type { WalletContext, WalletDb, WalletTx } from './context';
import type { FraudGuard } from './fraud';
import type { Ledger } from './ledger';
import type { MerchantBlockService } from './merchant-blocks';
import type { MovementService } from './movements';
import { cardDeclines, cards, transfers } from './schema';

type CardRow = typeof cards.$inferSelect;

/** Una tarjeta en la mano: se puede congelar y descongelar. */
const IN_USE: CardStatus[] = ['activa', 'congelada'];
const VALID_YEARS = 4;
const DECLINES_SHOWN = 10;
const DECLINES_KEPT_MS = 365 * 24 * 3600_000;

/** Una compra que la tarjeta no deja pasar, con el porqué. */
class DeclinedPurchase extends LumenError {
  constructor(readonly reason: CardDeclineReason) {
    super('CARD_DECLINED');
  }
}

const declineReason = (error: unknown): CardDeclineReason | null => {
  if (error instanceof DeclinedPurchase) return error.reason;
  return error instanceof LumenError && error.code === 'INSUFFICIENT_FUNDS' ? 'saldo' : null;
};

const two = (n: number) => String(n).padStart(2, '0');

/** Tarjetas y sus controles (BAN-03 a BAN-06, BAN-42, BAN-44). */
export class CardService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accountService: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
    private readonly merchantBlocks: MerchantBlockService,
    private readonly fraud: FraudGuard,
  ) {}

  private rows(ownerId: string, db: WalletDb | WalletTx = this.ctx.db) {
    return db
      .select()
      .from(cards)
      .where(and(eq(cards.ownerId, ownerId), ne(cards.status, 'cancelada')))
      .orderBy(asc(cards.id));
  }

  /**
   * Lo gastado este mes con las tarjetas de ese tipo, también con las ya canceladas: cancelar la
   * tarjeta y pedir otra no estrena límite. Las desechables, de un solo pago, van cada una por su lado.
   */
  private async spentThisMonth(card: CardRow, db: WalletDb | WalletTx = this.ctx.db) {
    const { from } = monthRange(monthOf(this.ctx.clock.now()));
    const sameLimit =
      card.kind === 'desechable'
        ? eq(cards.id, card.id)
        : and(eq(cards.ownerId, card.ownerId), eq(cards.kind, card.kind));
    const [row] = await db
      .select({ total: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
      .from(transfers)
      .innerJoin(cards, eq(cards.id, transfers.cardId))
      .where(and(sameLimit, gte(transfers.createdAt, from)));
    return Number(row!.total);
  }

  private async holderName(ownerId: string): Promise<string> {
    return (await this.ctx.identity.standing(ownerId)).name.toUpperCase();
  }

  private async view(row: CardRow, holder: string): Promise<Card> {
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      last4: row.last4,
      expiry: row.expiry,
      holder: row.nameOnCard ?? holder,
      controls: {
        online: row.online,
        contactless: row.contactless,
        abroad: row.abroad,
        atm: row.atm,
        monthlyLimitCents: row.monthlyLimitCents,
        blockedCategories: row.blockedCategories,
      },
      spentThisMonthCents: await this.spentThisMonth(row),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(ownerId: string): Promise<CardList> {
    await this.accountService.require(ownerId);
    const [rows, holder] = await Promise.all([this.rows(ownerId), this.holderName(ownerId)]);
    return { cards: await Promise.all(rows.map((row) => this.view(row, holder))) };
  }

  private async owned(ownerId: string, cardId: string): Promise<CardRow> {
    const [row] = await this.ctx.db
      .select()
      .from(cards)
      .where(and(eq(cards.id, cardId), eq(cards.ownerId, ownerId), ne(cards.status, 'cancelada')));
    // La tarjeta de otra persona no existe para quien pregunta.
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  async get(ownerId: string, cardId: string): Promise<Card> {
    return this.view(await this.owned(ownerId, cardId), await this.holderName(ownerId));
  }

  /**
   * Emite la tarjeta en la entidad y guarda sus cuatro últimas cifras y los controles de fábrica. La
   * cuenta se bloquea para que dos peticiones a la vez no pasen del máximo de tarjetas de ese tipo.
   */
  private async issue(
    ownerId: string,
    kind: CardKind,
    max: number,
    extra: Pick<CardRow, 'status' | 'nameOnCard' | 'shippingAddress'>,
  ): Promise<Card> {
    const [row] = await this.ctx.db.transaction(async (tx) => {
      const account = await this.accountService.lock(tx, ownerId);
      const sameKind = (await this.rows(ownerId, tx)).filter((card) => card.kind === kind);
      if (sameKind.length >= max) throw new LumenError('CONFLICT');
      const { cardRef, last4 } = await this.ctx.bank.issueCard(account.providerRef);
      const createdAt = this.ctx.clock.now();
      const [year, month] = monthOf(createdAt).split('-').map(Number) as [number, number];
      return tx
        .insert(cards)
        .values({
          id: uuidv7(createdAt.getTime()),
          accountId: account.id,
          ownerId,
          kind,
          last4,
          expiry: `${two(month)}/${two((year + VALID_YEARS) % 100)}`,
          providerRef: cardRef,
          online: true,
          contactless: kind === 'fisica',
          abroad: false,
          atm: kind === 'fisica',
          monthlyLimitCents: CARD_LIMIT_DEFAULT_CENTS,
          blockedCategories: [],
          createdAt,
          ...extra,
        })
        .returning();
    });
    return this.view(row!, await this.holderName(ownerId));
  }

  /** Una tarjeta virtual por persona y unas pocas desechables a la vez (BAN-03, BAN-05). */
  create(ownerId: string, input: CardCreate): Promise<Card> {
    return this.issue(ownerId, input.kind, input.kind === 'virtual' ? 1 : DISPOSABLE_CARDS_MAX, {
      status: 'activa',
      nameOnCard: null,
      shippingAddress: null,
    });
  }

  /** Pide la tarjeta física (BAN-04): llega sin activar. */
  orderPhysical(ownerId: string, input: PhysicalCardOrder): Promise<Card> {
    return this.issue(ownerId, 'fisica', 1, {
      status: 'pedida',
      nameOnCard: input.nameOnCard.toUpperCase(),
      shippingAddress: input.address,
    });
  }

  /**
   * Cambia una tarjeta que siga en uno de esos estados. Se comprueba al escribir: una tarjeta
   * cancelada o gastada entre medias no vuelve a la vida.
   */
  private async change(
    ownerId: string,
    cardId: string,
    from: CardStatus[],
    changes: Partial<CardRow>,
  ): Promise<void> {
    const changed = await this.ctx.db
      .update(cards)
      .set(changes)
      .where(and(eq(cards.id, cardId), eq(cards.ownerId, ownerId), inArray(cards.status, from)))
      .returning({ id: cards.id });
    if (changed.length) return;
    await this.owned(ownerId, cardId);
    throw new LumenError('CONFLICT');
  }

  /** Activa la tarjeta física cuando llega. */
  async activate(ownerId: string, cardId: string): Promise<Card> {
    await this.change(ownerId, cardId, ['pedida'], { status: 'activa' });
    return this.get(ownerId, cardId);
  }

  /** Congela o descongela y cambia controles (BAN-06, BAN-42). */
  async update(ownerId: string, cardId: string, { frozen, controls }: CardUpdate): Promise<Card> {
    if (frozen !== undefined) {
      await this.change(ownerId, cardId, IN_USE, {
        ...controls,
        status: frozen ? 'congelada' : 'activa',
      });
    } else if (controls && Object.keys(controls).length) {
      await this.change(ownerId, cardId, ['pedida', ...IN_USE], controls);
    }
    return this.get(ownerId, cardId);
  }

  cancel(ownerId: string, cardId: string): Promise<void> {
    return this.change(ownerId, cardId, ['pedida', ...IN_USE], { status: 'cancelada' });
  }

  /** Número completo y código: se piden a la entidad en el momento y no se guardan ni se registran. */
  async details(ownerId: string, cardId: string): Promise<CardDetails> {
    const row = await this.owned(ownerId, cardId);
    if (row.status === 'pedida') throw new LumenError('CONFLICT');
    return { ...(await this.ctx.bank.cardSecrets(row.providerRef)), expiry: row.expiry };
  }

  /** La tarjeta vale hasta el último día del mes que lleva impreso. */
  private isExpired({ expiry }: CardRow): boolean {
    const [month, year] = expiry.split('/');
    return `20${year}-${month}` < monthOf(this.ctx.clock.now());
  }

  /** Por qué los controles de la tarjeta no dejan pasar la compra; `null` si la dejan. */
  private refusal(row: CardRow, purchase: CardPurchase, spentCents: number) {
    const channelOn = { online: row.online, contactless: row.contactless, cajero: row.atm };
    if (row.status === 'congelada' || row.status === 'cancelada') return row.status;
    if (row.status !== 'activa') return 'inactiva';
    if (this.isExpired(row)) return 'caducada';
    if (!channelOn[purchase.channel]) return 'canal';
    if (purchase.abroad && !row.abroad) return 'extranjero';
    if (purchase.category && row.blockedCategories.includes(purchase.category)) return 'categoria';
    return spentCents + purchase.amountCents > row.monthlyLimitCents ? 'limite' : null;
  }

  private async authorize(tx: WalletTx, row: CardRow, purchase: CardPurchase): Promise<void> {
    const refusal = this.refusal(row, purchase, await this.spentThisMonth(row, tx));
    if (refusal) throw new DeclinedPurchase(refusal);
    if (await this.merchantBlocks.isBlocked(row.ownerId, purchase.merchant, tx)) {
      throw new DeclinedPurchase('comercio');
    }
    // Sacar efectivo es otra forma de vaciar la cuenta: con los envíos parados, tampoco (BAN-32).
    if (purchase.channel === 'cajero' && (await this.fraud.activeHold(row.ownerId, tx))) {
      throw new DeclinedPurchase('seguridad');
    }
  }

  /** Las últimas compras rechazadas con una tarjeta propia. */
  async declines(ownerId: string, cardId: string): Promise<CardDecline[]> {
    await this.owned(ownerId, cardId);
    const rows = await this.ctx.db
      .select()
      .from(cardDeclines)
      .where(eq(cardDeclines.cardId, cardId))
      .orderBy(desc(cardDeclines.id))
      .limit(DECLINES_SHOWN);
    return rows.map(({ id, merchant, amountCents, channel, reason, createdAt }) => ({
      id,
      merchant,
      amountCents,
      channel,
      reason,
      at: createdAt.toISOString(),
    }));
  }

  /** Las rechazadas con cualquiera de sus tarjetas desde una fecha, para avisar. */
  async declinesSince(ownerId: string, since: Date) {
    return this.ctx.db
      .select({
        id: cardDeclines.id,
        amountCents: cardDeclines.amountCents,
        createdAt: cardDeclines.createdAt,
        /** Una tarjeta cancelada ya no se puede abrir. */
        cardId: sql<string | null>`case when ${cards.status} <> 'cancelada' then ${cards.id} end`,
      })
      .from(cardDeclines)
      .innerJoin(cards, eq(cards.id, cardDeclines.cardId))
      .where(and(eq(cardDeclines.ownerId, ownerId), gte(cardDeclines.id, idFrom(since))))
      .orderBy(desc(cardDeclines.id))
      .limit(DECLINES_SHOWN);
  }

  /**
   * Autoriza una compra con la tarjeta. Una rechazada queda apuntada con su motivo, fuera de la
   * transacción, que se ha deshecho: así se sabe qué arreglar o que alguien prueba la tarjeta.
   */
  async purchase(ownerId: string, cardId: string, input: CardPurchase): Promise<Movement> {
    try {
      return await this.charge(ownerId, cardId, input);
    } catch (error) {
      const reason = declineReason(error);
      if (reason) {
        const createdAt = this.ctx.clock.now();
        const { merchant, amountCents, channel } = input;
        await this.ctx.db
          .insert(cardDeclines)
          .values({
            id: uuidv7(createdAt.getTime()),
            ownerId,
            cardId,
            merchant,
            amountCents,
            channel,
            reason,
            operationKey: input.idempotencyKey,
            createdAt,
          })
          .onConflictDoNothing();
      }
      throw error;
    }
  }

  /**
   * Aplica los controles y escribe el asiento. Una tarjeta desechable se destruye tras su primer
   * pago (BAN-05).
   */
  private async charge(ownerId: string, cardId: string, input: CardPurchase): Promise<Movement> {
    const done = await this.ledger.find(ownerId, input.idempotencyKey);
    const [account, exterior] = await Promise.all([
      done ? this.accountService.require(ownerId) : this.accountService.requireVerified(ownerId),
      this.accountService.exterior(),
    ]);
    const transfer = await this.ledger.run(async (tx) => {
      // La tarjeta se bloquea para que dos compras a la vez no se salten el límite mensual ni gasten
      // dos veces una desechable.
      const [row] = await tx
        .select()
        .from(cards)
        .where(and(eq(cards.id, cardId), eq(cards.ownerId, ownerId)))
        .for('update');
      if (!row) throw new LumenError('NOT_FOUND');
      // Un reintento ya se autorizó en su momento: el libro devuelve el mismo asiento.
      const repeated = await this.ledger.find(ownerId, input.idempotencyKey, tx);
      if (!repeated) await this.authorize(tx, row, input);
      const posted = await this.ledger.post(tx, {
        kind: 'tarjeta',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: account,
        credit: exterior,
        amountCents: input.amountCents,
        concept: input.merchant,
        cardId,
      });
      if (row.kind === 'desechable') {
        await tx.update(cards).set({ status: 'cancelada' }).where(eq(cards.id, cardId));
      }
      return posted;
    });
    const [movement] = await this.movements.hydrate(account, [transfer]);
    return movement!;
  }

  /** Las compras rechazadas se borran pasado un año: solo sirven para saber qué pasó. */
  async purgeExpired(): Promise<void> {
    const limit = new Date(this.ctx.clock.now().getTime() - DECLINES_KEPT_MS);
    await this.ctx.db.delete(cardDeclines).where(lt(cardDeclines.createdAt, limit));
  }

  /** Baja de la cuenta de LUMEN: las tarjetas se cancelan y pierden nombre y dirección. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(cardDeclines).where(eq(cardDeclines.ownerId, ownerId));
    await this.ctx.db
      .update(cards)
      .set({ status: 'cancelada', nameOnCard: null, shippingAddress: null })
      .where(eq(cards.ownerId, ownerId));
  }
}
