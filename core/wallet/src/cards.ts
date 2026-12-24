import {
  CARD_LIMIT_DEFAULT_CENTS,
  DISPOSABLE_CARDS_MAX,
  LumenError,
  type Card,
  type CardCreate,
  type CardDetails,
  type CardKind,
  type CardList,
  type CardPurchase,
  type CardUpdate,
  type Movement,
  type PhysicalCardOrder,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, gte, ne, sql } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletDb, WalletTx } from './context';
import type { Ledger } from './ledger';
import type { MerchantBlockService } from './merchant-blocks';
import type { MovementService } from './movements';
import { cards, transfers } from './schema';

type CardRow = typeof cards.$inferSelect;

const VALID_YEARS = 4;
const two = (n: number) => String(n).padStart(2, '0');

/** Tarjetas y sus controles (BAN-03 a BAN-06, BAN-42, BAN-44). */
export class CardService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accountService: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
    private readonly merchantBlocks: MerchantBlockService,
  ) {}

  private rows(ownerId: string) {
    return this.ctx.db
      .select()
      .from(cards)
      .where(and(eq(cards.ownerId, ownerId), ne(cards.status, 'cancelada')))
      .orderBy(asc(cards.id));
  }

  /** Lo gastado con la tarjeta desde el día 1 del mes en curso (UTC). */
  private async spentThisMonth(cardId: string, db: WalletDb | WalletTx = this.ctx.db) {
    const now = this.ctx.clock.now();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [row] = await db
      .select({ total: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
      .from(transfers)
      .where(and(eq(transfers.cardId, cardId), gte(transfers.createdAt, monthStart)));
    return Number(row?.total ?? 0);
  }

  private async holderName(ownerId: string): Promise<string> {
    const [profile] = await this.ctx.identity.profiles([ownerId]);
    return (profile?.displayName ?? profile?.username ?? '').toUpperCase();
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
      spentThisMonthCents: await this.spentThisMonth(row.id),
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

  /** Emite la tarjeta en la entidad y guarda sus cuatro últimas cifras y los controles de fábrica. */
  private async issue(
    ownerId: string,
    kind: CardKind,
    extra: Pick<CardRow, 'status' | 'nameOnCard' | 'shippingAddress'>,
  ): Promise<Card> {
    const account = await this.accountService.require(ownerId);
    const { cardRef, last4 } = await this.ctx.bank.issueCard(account.providerRef);
    const createdAt = this.ctx.clock.now();
    const [row] = await this.ctx.db
      .insert(cards)
      .values({
        id: uuidv7(createdAt.getTime()),
        accountId: account.id,
        ownerId,
        kind,
        last4,
        expiry: `${two(createdAt.getUTCMonth() + 1)}/${two((createdAt.getUTCFullYear() + VALID_YEARS) % 100)}`,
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
    return this.view(row!, await this.holderName(ownerId));
  }

  /** Una tarjeta virtual por persona y unas pocas desechables a la vez (BAN-03, BAN-05). */
  async create(ownerId: string, input: CardCreate): Promise<Card> {
    const sameKind = (await this.rows(ownerId)).filter((card) => card.kind === input.kind);
    const max = input.kind === 'virtual' ? 1 : DISPOSABLE_CARDS_MAX;
    if (sameKind.length >= max) throw new LumenError('CONFLICT');
    return this.issue(ownerId, input.kind, {
      status: 'activa',
      nameOnCard: null,
      shippingAddress: null,
    });
  }

  /** Pide la tarjeta física (BAN-04): llega sin activar. */
  async orderPhysical(ownerId: string, input: PhysicalCardOrder): Promise<Card> {
    if ((await this.rows(ownerId)).some((card) => card.kind === 'fisica')) {
      throw new LumenError('CONFLICT');
    }
    return this.issue(ownerId, 'fisica', {
      status: 'pedida',
      nameOnCard: input.nameOnCard.toUpperCase(),
      shippingAddress: input.address,
    });
  }

  /** Activa la tarjeta física cuando llega. */
  async activate(ownerId: string, cardId: string): Promise<Card> {
    const row = await this.owned(ownerId, cardId);
    if (row.status !== 'pedida') throw new LumenError('CONFLICT');
    await this.ctx.db.update(cards).set({ status: 'activa' }).where(eq(cards.id, cardId));
    return this.get(ownerId, cardId);
  }

  /** Congela o descongela y cambia controles (BAN-06, BAN-42). */
  async update(ownerId: string, cardId: string, input: CardUpdate): Promise<Card> {
    const row = await this.owned(ownerId, cardId);
    if (input.frozen !== undefined && row.status === 'pedida') throw new LumenError('CONFLICT');
    await this.ctx.db
      .update(cards)
      .set({
        ...input.controls,
        ...(input.frozen === undefined ? {} : { status: input.frozen ? 'congelada' : 'activa' }),
      })
      .where(eq(cards.id, cardId));
    return this.get(ownerId, cardId);
  }

  async cancel(ownerId: string, cardId: string): Promise<void> {
    await this.owned(ownerId, cardId);
    await this.ctx.db.update(cards).set({ status: 'cancelada' }).where(eq(cards.id, cardId));
  }

  /** Número completo y código: se piden a la entidad en el momento y no se guardan ni se registran. */
  async details(ownerId: string, cardId: string): Promise<CardDetails> {
    const row = await this.owned(ownerId, cardId);
    if (row.status === 'pedida') throw new LumenError('CONFLICT');
    return { ...(await this.ctx.bank.cardSecrets(row.providerRef)), expiry: row.expiry };
  }

  /** `true` si los controles de la tarjeta dejan pasar la compra. */
  private allows(row: CardRow, purchase: CardPurchase, spentCents: number): boolean {
    const channelOn = { online: row.online, contactless: row.contactless, cajero: row.atm };
    return (
      row.status === 'activa' &&
      channelOn[purchase.channel] &&
      (row.abroad || !purchase.abroad) &&
      !(purchase.category && row.blockedCategories.includes(purchase.category)) &&
      spentCents + purchase.amountCents <= row.monthlyLimitCents
    );
  }

  /**
   * Autoriza una compra con la tarjeta: aplica sus controles y escribe el asiento. Una tarjeta
   * desechable se destruye tras su primer pago (BAN-05).
   */
  async purchase(ownerId: string, cardId: string, input: CardPurchase): Promise<Movement> {
    const [account, exterior] = await Promise.all([
      this.accountService.require(ownerId),
      this.accountService.exterior(),
    ]);
    const repeated = await this.ledger.find(ownerId, input.idempotencyKey);
    if (repeated && repeated.cardId !== cardId) throw new LumenError('CONFLICT');
    const transfer =
      repeated ??
      (await this.ctx.db.transaction(async (tx) => {
        // La tarjeta se bloquea para que dos compras a la vez no se salten el límite mensual.
        const [row] = await tx
          .select()
          .from(cards)
          .where(and(eq(cards.id, cardId), eq(cards.ownerId, ownerId)))
          .for('update');
        if (!row) throw new LumenError('NOT_FOUND');
        const declined =
          !this.allows(row, input, await this.spentThisMonth(cardId, tx)) ||
          (await this.merchantBlocks.isBlocked(tx, ownerId, input.merchant));
        if (declined) throw new LumenError('CARD_DECLINED');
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
      }));
    const [movement] = await this.movements.hydrate(account, [transfer]);
    return movement!;
  }

  /** Baja de la cuenta de LUMEN: las tarjetas se cancelan y pierden nombre y dirección. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(cards)
      .set({ status: 'cancelada', nameOnCard: null, shippingAddress: null })
      .where(eq(cards.ownerId, ownerId));
  }
}
