import {
  GROUP_ORDER_HOURS,
  GROUP_PARTS_MAX,
  LumenError,
  type GroupOrderCreate,
  type OrderMode,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { ComidaContext, ComidaTx } from './context';
import type { RestaurantService } from './restaurants';
import { groupOrders, orderItems, orders } from './schema';

const OPEN_MS = GROUP_ORDER_HOURS * 3600_000;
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

  /** Partes sin cancelar de un grupo. Dentro de una transacción se cuenta con el grupo bloqueado. */
  private async partCount(db: ComidaContext['db'] | ComidaTx, groupId: string): Promise<number> {
    const [found] = await db
      .select({ parts: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(eq(orders.groupId, groupId), isNull(orders.cancelledAt)));
    return found?.parts ?? 0;
  }

  async create(hostId: string, input: GroupOrderCreate): Promise<GroupOrderView> {
    const restaurant = await this.restaurants.row(input.restaurantId);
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

  /** Cerrado o caducado, el enlace deja de enseñarlo a quien no tomó parte. */
  async get(viewerId: string, id: string): Promise<GroupOrderView> {
    const row = await this.row(id);
    if (!this.isOpen(row) && row.hostId !== viewerId) {
      const [mine] = await this.ctx.db
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.groupId, id), eq(orders.ownerId, viewerId)))
        .limit(1);
      if (!mine) throw new LumenError('NOT_FOUND');
    }
    const [restaurant, parts] = await Promise.all([
      this.restaurants.row(row.restaurantId),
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
    return {
      id,
      restaurantId: row.restaurantId,
      restaurantName: restaurant.name,
      mode: row.mode,
      address: row.address,
      open: this.isOpen(row),
      hostId: row.hostId,
      feePending: row.mode === 'domicilio' && !parts.length,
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
  async joinable(id: string, restaurantId: string) {
    const row = await this.row(id);
    if (row.restaurantId !== restaurantId || !this.isOpen(row)) throw new LumenError('CONFLICT');
    const parts = await this.partCount(this.ctx.db, id);
    if (parts >= GROUP_PARTS_MAX) throw new LumenError('CONFLICT');
    return { id, mode: row.mode, address: row.address, paysFee: parts === 0 };
  }

  /**
   * Con el grupo bloqueado, comprueba que sigue abierto, que cabe una parte más y que el envío lo
   * paga quien se calculó: si dos partes llegan a la vez, la segunda no lo paga otra vez (se rechaza
   * y recalcula).
   */
  async hold(tx: ComidaTx, id: string, paysFee: boolean): Promise<void> {
    const [row] = await tx.select().from(groupOrders).where(eq(groupOrders.id, id)).for('update');
    const parts = await this.partCount(tx, id);
    if (!row || !this.isOpen(row) || parts >= GROUP_PARTS_MAX || (parts === 0) !== paysFee)
      throw new LumenError('CONFLICT');
  }

  /** Los grupos que abrió una cuenta, para su copia de datos. */
  async hosted(hostId: string) {
    const rows = await this.ctx.db
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.hostId, hostId))
      .orderBy(asc(groupOrders.id));
    return rows.map(({ mode, address, createdAt }) => ({
      mode,
      address,
      createdAt: createdAt.toISOString(),
    }));
  }

  /**
   * Baja de la cuenta: los grupos que abrió se cierran y pierden la dirección, también en los
   * pedidos de quienes se sumaron, porque es la suya.
   */
  async purge(hostId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const closed = await tx
        .update(groupOrders)
        .set({ address: '', closedAt: this.ctx.clock.now() })
        .where(eq(groupOrders.hostId, hostId))
        .returning({ id: groupOrders.id });
      if (!closed.length) return;
      const ids = closed.map((group) => group.id);
      await tx.update(orders).set({ address: '' }).where(inArray(orders.groupId, ids));
    });
  }
}
