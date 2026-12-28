import {
  GROUP_ORDER_HOURS,
  GROUP_PARTS_EACH,
  GROUP_PARTS_MAX,
  LumenError,
  type GroupOrderCreate,
  type OrderMode,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, gt, inArray, isNull, lt, ne, not, or, sql } from 'drizzle-orm';
import type { ComidaContext, ComidaTx } from './context';
import { DAY_MS, HOUR_MS, NOTES_KEPT_DAYS } from './localtime';
import { type RestaurantService } from './restaurants';
import { CLAIMED, groupOrders, NEVER_ARRIVED, orderItems, orders } from './schema';
import { isClosed, statusOf } from './timeline';

const OPEN_MS = GROUP_ORDER_HOURS * HOUR_MS;
type GroupRow = typeof groupOrders.$inferSelect;

/** Un pedido de grupo antes de ponerle nombres: de eso se encarga el servidor con el Núcleo. */
export interface GroupOrderView {
  id: string;
  restaurantId: string;
  restaurantName: string;
  mode: OrderMode;
  address: string;
  open: boolean;
  hostId: string;
  feePending: boolean;
  freeDelivery?: true;
  parts: { ownerId: string; itemCount: number; totalCents: number }[];
}

/**
 * Pedido de grupo (COM-14). El grupo no mueve dinero: cada parte es un pedido normal de quien la
 * pide, con su propio pago, atado al grupo. Quien tiene el enlace ve el grupo y puede sumarse.
 */
export class GroupOrderService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly restaurants: RestaurantService,
  ) {}

  private isOpen(row: GroupRow): boolean {
    return !row.closedAt && this.ctx.clock.now().getTime() - row.createdAt.getTime() < OPEN_MS;
  }

  private async row(id: string): Promise<GroupRow> {
    const [row] = await this.ctx.db.select().from(groupOrders).where(eq(groupOrders.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** El grupo, si nadie de los dos ha bloqueado al otro: su enlace enseña dónde vive quien lo abrió. */
  private async reachable(viewerId: string, id: string): Promise<GroupRow> {
    const row = await this.row(id);
    const isGuest = row.hostId !== viewerId;
    if (isGuest && (await this.ctx.isBlockedBetween(viewerId, row.hostId)))
      throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Partes sin cancelar de un grupo; con `ownerId`, las de esa persona. */
  private partCount(
    db: ComidaContext['db'] | ComidaTx,
    groupId: string,
    ownerId?: string,
  ): Promise<number> {
    return db.$count(
      orders,
      and(
        eq(orders.groupId, groupId),
        isNull(orders.cancelledAt),
        ownerId ? eq(orders.ownerId, ownerId) : undefined,
      ),
    );
  }

  /** Cabe otra parte de esta persona: una sola no puede quedarse con el sitio de los demás. */
  private async assertRoom(
    db: ComidaContext['db'] | ComidaTx,
    id: string,
    ownerId: string,
  ): Promise<void> {
    if ((await this.partCount(db, id)) >= GROUP_PARTS_MAX) throw new LumenError('CONFLICT');
    if ((await this.partCount(db, id, ownerId)) >= GROUP_PARTS_EACH)
      throw new LumenError('LIMIT_REACHED');
  }

  /**
   * De estos pedidos, los que ya no enseñan la dirección: es la de quien abrió el grupo, y a los demás
   * solo les sirve mientras su parte está en marcha.
   */
  async withoutAddress(rows: (typeof orders.$inferSelect)[]): Promise<Set<string>> {
    const now = this.ctx.clock.now();
    const done = rows.filter(
      (row) => row.groupId && ['cancelado', 'entregado'].includes(statusOf(row, now)),
    );
    if (!done.length) return new Set();
    const hosts = await this.ctx.db
      .select({ id: groupOrders.id, hostId: groupOrders.hostId })
      .from(groupOrders)
      .where(inArray(groupOrders.id, [...new Set(done.map((row) => row.groupId!))]));
    const hostOf = new Map(hosts.map(({ id, hostId }) => [id, hostId]));
    const isGuest = (row: (typeof rows)[number]) => hostOf.get(row.groupId!) !== row.ownerId;
    return new Set(done.filter(isGuest).map((row) => row.id));
  }

  /** Si alguna parte sigue pagando el envío, aunque quien lo pagó se haya ido después. */
  private async isFeePaid(db: ComidaContext['db'] | ComidaTx, groupId: string): Promise<boolean> {
    const [payer] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.groupId, groupId),
          gt(orders.deliveryFeeCents, 0),
          or(isNull(orders.cancelledAt), and(orders.feeKept, isNull(orders.feeRefundKey))),
        ),
      )
      .limit(1);
    return !!payer;
  }

  /** De estos pedidos, los que pagan el envío de un grupo en el que queda alguien más. */
  async feePayers(
    rows: (typeof orders.$inferSelect)[],
    db: ComidaContext['db'] | ComidaTx = this.ctx.db,
  ): Promise<Set<string>> {
    const payers = rows.filter((row) => row.groupId && row.deliveryFeeCents && !row.cancelledAt);
    if (!payers.length) return new Set();
    const groupIds = [...new Set(payers.map((row) => row.groupId!))];
    const parts = await db
      .select({ id: orders.id, groupId: orders.groupId })
      .from(orders)
      .where(and(inArray(orders.groupId, groupIds), isNull(orders.cancelledAt)));
    const isShared = (row: (typeof rows)[number]) =>
      parts.some((part) => part.groupId === row.groupId && part.id !== row.id);
    return new Set(payers.filter(isShared).map((row) => row.id));
  }

  /**
   * Con el grupo bloqueado y una parte recién ida o devuelta porque no llegó: si no queda ninguna a la
   * que se le llevara, no hubo reparto y el envío que se había guardado para el resto también se
   * devuelve (R9A-01, R8A-04). Devuelve de qué pedidos.
   */
  async releaseFee(tx: ComidaTx, groupId: string): Promise<(typeof orders.$inferSelect)[]> {
    const delivered = await tx.$count(
      orders,
      and(eq(orders.groupId, groupId), isNull(orders.cancelledAt), not(NEVER_ARRIVED)),
    );
    if (delivered) return [];
    return tx
      .update(orders)
      .set({ feeRefundKey: sql`gen_random_uuid()` })
      .where(
        and(
          eq(orders.groupId, groupId),
          orders.feeKept,
          isNull(orders.feeRefundKey),
          isNull(orders.settlementId),
        ),
      )
      .returning();
  }

  /** De estos grupos, los que tienen alguna parte que aún se puede ir o reclamar. */
  async changing(groupIds: string[], db: ComidaContext['db'] | ComidaTx): Promise<Set<string>> {
    if (!groupIds.length) return new Set();
    const now = this.ctx.clock.now();
    const parts = await db
      .select({ part: orders, claimed: sql<boolean>`${CLAIMED}` })
      .from(orders)
      .where(and(inArray(orders.groupId, groupIds), isNull(orders.cancelledAt)));
    const open = parts.filter(({ part, claimed }) => claimed || !isClosed(part, now));
    return new Set(open.flatMap(({ part }) => part.groupId ?? []));
  }

  /** Mientras se cancela una parte no entra ni sale otra: de ello depende quién paga el envío. */
  async lock(tx: ComidaTx, id: string): Promise<GroupRow | undefined> {
    const [row] = await tx.select().from(groupOrders).where(eq(groupOrders.id, id)).for('update');
    return row;
  }

  async create(hostId: string, input: GroupOrderCreate): Promise<GroupOrderView> {
    const restaurant = await this.restaurants.venue(input.restaurantId);
    const offered = input.mode === 'domicilio' ? restaurant.delivery : restaurant.pickup;
    if (!offered) throw new LumenError('VALIDATION_FAILED');
    const createdAt = this.ctx.clock.now();
    const id = uuidv7(createdAt.getTime());
    await this.ctx.db.insert(groupOrders).values({
      id,
      restaurantId: restaurant.id,
      hostId,
      mode: input.mode,
      address: input.mode === 'domicilio' ? input.address : '',
      createdAt,
    });
    return this.get(hostId, id);
  }

  /**
   * Cerrado o caducado, el enlace solo lo enseña a quien lo abrió y a quien sigue teniendo una parte;
   * la dirección, mientras esa parte no se haya entregado.
   */
  async get(viewerId: string, id: string): Promise<GroupOrderView> {
    const row = await this.reachable(viewerId, id);
    let address = row.address;
    if (!this.isOpen(row) && row.hostId !== viewerId) {
      const mine = await this.ctx.db
        .select()
        .from(orders)
        .where(
          and(eq(orders.groupId, id), eq(orders.ownerId, viewerId), isNull(orders.cancelledAt)),
        );
      if (!mine.length) throw new LumenError('NOT_FOUND');
      const hidden = await this.withoutAddress(mine);
      if (mine.every((part) => hidden.has(part.id))) address = '';
    }
    const [restaurant, feePaid, parts] = await Promise.all([
      this.restaurants.row(row.restaurantId),
      this.isFeePaid(this.ctx.db, id),
      this.ctx.db
        .select({
          ownerId: orders.ownerId,
          totalCents: orders.totalCents,
          itemCount: sql<number>`(select coalesce(sum(${orderItems.quantity}), 0)::int from ${orderItems} where ${orderItems.orderId} = ${orders.id})`,
        })
        .from(orders)
        .where(and(eq(orders.groupId, id), isNull(orders.cancelledAt)))
        .orderBy(asc(orders.id)),
    ]);
    const unpaid = row.mode === 'domicilio' && !feePaid;
    return {
      id,
      restaurantId: row.restaurantId,
      restaurantName: restaurant.name,
      mode: row.mode,
      address,
      open: this.isOpen(row),
      hostId: row.hostId,
      feePending: unpaid && restaurant.deliveryFeeCents > 0,
      ...(unpaid && !restaurant.deliveryFeeCents ? { freeDelivery: true as const } : {}),
      parts,
    };
  }

  /** Solo quien lo abrió lo cierra; cerrado ya no admite partes. */
  async close(hostId: string, id: string): Promise<void> {
    const closed = await this.ctx.db
      .update(groupOrders)
      .set({ closedAt: this.ctx.clock.now() })
      .where(and(eq(groupOrders.id, id), eq(groupOrders.hostId, hostId)))
      .returning({ id: groupOrders.id });
    if (!closed.length) throw new LumenError('NOT_FOUND');
  }

  /** El grupo al que se suma una parte: abierto y del mismo restaurante, con el envío que le toca. */
  async joinable(viewerId: string, id: string, restaurantId: string) {
    const row = await this.reachable(viewerId, id);
    if (row.restaurantId !== restaurantId || !this.isOpen(row)) throw new LumenError('CONFLICT');
    await this.assertRoom(this.ctx.db, id, viewerId);
    const feePaid = await this.isFeePaid(this.ctx.db, id);
    return { id, mode: row.mode, address: row.address, paysFee: !feePaid };
  }

  /**
   * Con el grupo bloqueado, comprueba que sigue abierto, que cabe una parte más y que el envío lo
   * paga quien se calculó: si dos partes llegan a la vez, la segunda no lo paga otra vez (se rechaza
   * y recalcula).
   */
  async hold(tx: ComidaTx, id: string, ownerId: string, paysFee: boolean): Promise<void> {
    const row = await this.lock(tx, id);
    await this.assertRoom(tx, id, ownerId);
    const pending = !(await this.isFeePaid(tx, id));
    if (!row || !this.isOpen(row) || pending !== paysFee) throw new LumenError('CONFLICT');
  }

  /** La dirección de un grupo, pasado el plazo de las de sus pedidos. */
  async purgeAddresses(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - NOTES_KEPT_DAYS * DAY_MS);
    await this.ctx.db
      .update(groupOrders)
      .set({ address: '' })
      .where(and(lt(groupOrders.createdAt, before), ne(groupOrders.address, '')));
  }

  /**
   * Baja de la cuenta: los grupos que abrió se cierran y pierden la dirección, también en los
   * pedidos de quienes se sumaron, porque es la suya.
   */
  async purge(hostId: string): Promise<void> {
    // Paso a paso y pedido a pedido: quien cancela su parte bloquea el suyo, el grupo y el de quien
    // pagó el envío, y con varios a la vez se esperarían el uno al otro (R3B-07). Repetirla acaba lo
    // que faltara.
    const closed = await this.ctx.db
      .update(groupOrders)
      .set({ address: '', closedAt: this.ctx.clock.now() })
      .where(eq(groupOrders.hostId, hostId))
      .returning({ id: groupOrders.id });
    if (!closed.length) return;
    const ids = closed.map((group) => group.id);
    const parts = await this.ctx.db
      .select({ id: orders.id })
      .from(orders)
      .where(inArray(orders.groupId, ids));
    for (const { id } of parts) {
      await this.ctx.db.update(orders).set({ address: '' }).where(eq(orders.id, id));
    }
  }
}
