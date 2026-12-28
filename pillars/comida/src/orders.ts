import {
  CLAIM_HISTORY_DAYS,
  eachOrFail,
  LumenError,
  MONEY_MAX_CENTS,
  ORDERS_CANCELLED_MAX,
  ORDERS_SHOWN,
  type MovementPlace,
  type Order,
  type OrderCreate,
  type OrderItem,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { DAY_MS, localNow, MINUTE_MS, NOTES_KEPT_DAYS } from './localtime';
import type { ComidaContext, ComidaTx } from './context';
import type { GroupOrderService } from './groups';
import { REFUND_DUE, type RefundService } from './refunds';
import { takesOrders, type RestaurantService } from './restaurants';
import {
  dishes,
  issues,
  LISTED,
  maybeCooking,
  orderIntents,
  orderItems,
  orders,
  restaurants,
  reviews,
  settlements,
} from './schema';
import {
  cancellationOf,
  courierProgress,
  rejectable,
  reportable,
  statusOf,
  timeline,
} from './timeline';
import { feeBackCents } from './settlements';

type OrderRow = typeof orders.$inferSelect;
type DishRow = typeof dishes.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;
type IntentRow = typeof orderIntents.$inferSelect;

/** Un cobro sin pedido se da por huérfano pasado este rato: antes puede estar aún en marcha. */
const INTENT_GRACE_MS = 10 * MINUTE_MS;
/** Un intento anulado sin cobro se sigue mirando este tiempo, por si el cobro llega tarde. */
const LATE_CHARGE_MS = DAY_MS;

/** Lo que puede tardar en acabar un cobro del que ya se fue quien pagaba (R10A-04). */
const RUNNING_MS = MINUTE_MS;

type Served = Pick<DishRow, 'allergens' | 'traces'> & Partial<Pick<DishRow, 'name' | 'diets'>>;

/** El plato sigue siendo el que se vio: mismo nombre, mismos alérgenos y ninguna dieta de menos. */
const isSameDish = (seen: Served, now: DishRow) =>
  (seen.name ?? now.name) === now.name &&
  sameValues(seen.allergens, now.allergens) &&
  sameValues(seen.traces, now.traces) &&
  (seen.diets ?? []).every((diet) => now.diets.includes(diet));

/** Los mismos valores, en cualquier orden. */
const sameValues = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value) => b.includes(value));

/** El pedido de quien pregunta, bloqueado hasta que acabe la transacción. */
export async function lockOwned(tx: ComidaTx, ownerId: string, id: string): Promise<OrderRow> {
  const [row] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.ownerId, ownerId)))
    .for('update');
  if (!row) throw new LumenError('NOT_FOUND');
  return row;
}

/** Pedidos a domicilio y para recoger, pagados con la Cartera (COM-10 a COM-12, COM-24, COM-38). */
export class OrderService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly restaurants: RestaurantService,
    private readonly groups: GroupOrderService,
    private readonly refunds: RefundService,
  ) {}

  private async view(rows: OrderRow[]): Promise<Order[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const items = await this.ctx.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, ids))
      .orderBy(asc(orderItems.position));
    const onMenu = await this.ctx.db
      .select({ id: dishes.id })
      .from(dishes)
      .where(and(inArray(dishes.id, [...new Set(items.map((i) => i.dishId))]), dishes.available));
    const stillThere = new Set(onMenu.map((dish) => dish.id));
    const reported = await this.ctx.db.select().from(issues).where(inArray(issues.orderId, ids));
    const issueOf = new Map(reported.map((issue) => [issue.orderId, issue]));
    const venues = await this.ctx.db
      .select({
        id: restaurants.id,
        cuisine: restaurants.cuisine,
        address: restaurants.address,
        listed: sql<boolean>`${LISTED}`,
      })
      .from(restaurants)
      .where(inArray(restaurants.id, [...new Set(rows.map((row) => row.restaurantId))]));
    const venueOf = new Map(venues.map((venue) => [venue.id, venue]));
    const written = await this.ctx.db
      .select({ venue: reviews.restaurantId, author: reviews.authorId })
      .from(reviews)
      .where(
        and(
          inArray(reviews.restaurantId, [...venueOf.keys()]),
          inArray(reviews.authorId, [...new Set(rows.map((row) => row.ownerId))]),
          isNull(reviews.deletedAt),
        ),
      );
    const isReviewed = (row: OrderRow) =>
      written.some(({ venue, author }) => venue === row.restaurantId && author === row.ownerId);
    const itemView = (item: ItemRow): OrderItem => ({
      name: item.name,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      note: item.note,
      dishId: stillThere.has(item.dishId) ? item.dishId : null,
      ...(item.allergens && item.traces ? { allergens: item.allergens, traces: item.traces } : {}),
    });
    const now = this.ctx.clock.now();
    const [feePayers, hidden] = await Promise.all([
      this.groups.feePayers(rows),
      this.groups.withoutAddress(rows),
    ]);
    return rows.map((row) => {
      const { acceptedAt, readyAt, etaAt } = timeline(row);
      const issue = issueOf.get(row.id);
      const progress = courierProgress(row, now);
      return {
        id: row.id,
        restaurantId: row.restaurantId,
        restaurantName: row.restaurantName,
        cuisine: venueOf.get(row.restaurantId)?.cuisine,
        venueAddress: venueOf.get(row.restaurantId)?.address,
        ...(venueOf.get(row.restaurantId)?.listed ? { venueListed: true as const } : {}),
        ...(isReviewed(row) ? { reviewed: true as const } : {}),
        mode: row.mode,
        status: statusOf(row, now),
        items: items.filter((item) => item.orderId === row.id).map(itemView),
        address: hidden.has(row.id) ? '' : row.address,
        instructions: row.instructions,
        contactless: row.contactless,
        subtotalCents: row.subtotalCents,
        deliveryFeeCents: row.deliveryFeeCents,
        totalCents: row.totalCents,
        refundedCents: row.refundCents + feeBackCents(row),
        acceptedAt: acceptedAt.toISOString(),
        readyAt: readyAt.toISOString(),
        etaAt: etaAt.toISOString(),
        cancellation: cancellationOf(row, now, feePayers.has(row.id)),
        issue: issue
          ? {
              reason: issue.reason,
              refundCents: row.refundCents,
              createdAt: issue.createdAt.toISOString(),
              ...(issue.status === 'devuelta' ? {} : { status: issue.status }),
              ...(issue.answer ? { answer: issue.answer } : {}),
            }
          : null,
        canReport: !issue && reportable(row, now),
        rejected: row.rejected,
        courier: progress === null ? null : { progress },
        groupId: row.groupId,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  private async byKey(ownerId: string, idempotencyKey: string): Promise<OrderRow | null> {
    const [row] = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.ownerId, ownerId), eq(orders.idempotencyKey, idempotencyKey)));
    return row ?? null;
  }

  private async owned(ownerId: string, id: string): Promise<OrderRow> {
    const [row] = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.ownerId, ownerId)));
    // El pedido de otra persona no existe para quien pregunta.
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Del más nuevo al más viejo; `before` es el último que ya se ha visto. */
  async list(ownerId: string, max = ORDERS_SHOWN, before?: string): Promise<Order[]> {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.ownerId, ownerId), before ? lt(orders.id, before) : undefined))
      .orderBy(desc(orders.id))
      .limit(max);
    return this.view(rows);
  }

  /**
   * El pedido hecho con una clave, para quien se quedó sin respuesta al pagar. Mientras se está
   * cobrando aún no se sabe: decir que no hay nada haría pagar otro.
   */
  async placedWith(ownerId: string, idempotencyKey: string): Promise<string[]> {
    // El intento se mira antes: deja de estar en la misma escritura que crea el pedido.
    const intent = await this.intentBy(ownerId, idempotencyKey);
    const order = await this.byKey(ownerId, idempotencyKey);
    if (order) return [order.id];
    const now = this.ctx.clock.now().getTime();
    if (intent && !intent.voidedAt && now - intent.createdAt.getTime() < RUNNING_MS) {
      throw new LumenError('CONFLICT');
    }
    return [];
  }

  private async intentBy(ownerId: string, idempotencyKey: string) {
    const [intent] = await this.ctx.db
      .select()
      .from(orderIntents)
      .where(
        and(eq(orderIntents.ownerId, ownerId), eq(orderIntents.idempotencyKey, idempotencyKey)),
      );
    return intent;
  }

  /** El pedido que se pagó o se devolvió con un movimiento, o el restaurante que cobró con él. */
  async ofMovement(accountId: string, movementId: string): Promise<MovementPlace | null> {
    const [[order], [settlement]] = await Promise.all([
      this.ctx.db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.ownerId, accountId),
            or(
              eq(orders.paymentId, movementId),
              eq(orders.refundId, movementId),
              eq(orders.feeRefundId, movementId),
            ),
          ),
        ),
      this.ctx.db
        .select({ id: settlements.restaurantId })
        .from(settlements)
        .innerJoin(restaurants, eq(restaurants.id, settlements.restaurantId))
        .where(and(eq(restaurants.ownerId, accountId), eq(settlements.payoutId, movementId))),
    ]);
    if (order) return { pillar: 'comida', kind: 'pedido', id: order.id };
    return settlement ? { pillar: 'comida', kind: 'ventas', id: settlement.id } : null;
  }

  async get(ownerId: string, id: string): Promise<Order> {
    const [order] = await this.view([await this.owned(ownerId, id)]);
    return order!;
  }

  /**
   * Hace el pedido: el servidor pone los precios, cobra con la Cartera y guarda el pedido. Repetir
   * la clave devuelve el mismo pedido sin cobrar otra vez; la de un pedido que falló y se devolvió ya
   * no vale, porque su cobro no está.
   */
  async create(ownerId: string, input: OrderCreate): Promise<Order> {
    const repeated = await this.byKey(ownerId, input.idempotencyKey);
    // Cancelado: quien paga otra vez quiere comer, no ver el pedido que anuló.
    if (repeated?.cancelledAt) throw new LumenError('CONFLICT');
    if (repeated) return this.get(ownerId, repeated.id);
    const restaurant = await this.restaurants.venue(input.restaurantId);
    // Quien lleva el local no se compra a sí mismo: serían ventas y reembolsos inventados.
    if (restaurant.ownerId === ownerId) throw new LumenError('FORBIDDEN');
    // En un pedido de grupo la forma de entrega y la dirección son las del grupo (COM-14).
    const group = input.groupId
      ? await this.groups.joinable(ownerId, input.groupId, restaurant.id)
      : null;
    const mode = group?.mode ?? input.mode;
    const offered = mode === 'domicilio' ? restaurant.delivery : restaurant.pickup;
    if (!offered) throw new LumenError('VALIDATION_FAILED');
    if (!takesOrders(restaurant, localNow(this.ctx.clock.now()))) throw new LumenError('CONFLICT');
    await this.assertServes(ownerId, restaurant.id);
    const menu = await this.restaurants.dishRows(
      restaurant.id,
      input.items.map((item) => item.dishId),
    );
    const dishOf = new Map(menu.map((dish) => [dish.id, dish]));
    // Un plato que no es de este restaurante o ya no está: el carrito está desfasado.
    if (input.items.some((item) => !dishOf.has(item.dishId))) throw new LumenError('CONFLICT');
    const lines = input.items.map(({ seen, ...item }, position) => {
      const dish = dishOf.get(item.dishId)!;
      // Ha cambiado desde que la persona lo vio: tiene que verlo antes de pagar.
      if (seen && !isSameDish(seen, dish)) throw new LumenError('CONFLICT');
      const { name, priceCents: unitPriceCents, allergens, traces } = dish;
      return { ...item, position, name, unitPriceCents, allergens, traces };
    });
    const subtotalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
    const paysFee = mode === 'domicilio' && (group?.paysFee ?? true);
    const deliveryFeeCents = paysFee ? restaurant.deliveryFeeCents : 0;
    const totalCents = subtotalCents + deliveryFeeCents;
    if (totalCents > MONEY_MAX_CENTS) throw new LumenError('VALIDATION_FAILED');
    // La carta ha cambiado desde que la persona vio el total: no se cobra otro importe.
    if (totalCents !== input.expectedTotalCents) throw new LumenError('CONFLICT');

    const createdAt = this.ctx.clock.now();
    // Queda escrito que se va a cobrar antes de cobrar (EST-40). Quien reintenta sigue con el mismo
    // intento: así pedido y devolución llevan siempre su identificador.
    await this.ctx.db
      .insert(orderIntents)
      .values({
        id: uuidv7(createdAt.getTime()),
        ownerId,
        idempotencyKey: input.idempotencyKey,
        createdAt,
      })
      .onConflictDoNothing();
    const intent = await this.intentBy(ownerId, input.idempotencyKey);
    if (!intent || intent.voidedAt) throw new LumenError('CONFLICT');
    const { id } = intent;
    const payment = await this.ctx.wallet
      .charge(ownerId, {
        amountCents: totalCents,
        merchant: restaurant.name,
        idempotencyKey: input.idempotencyKey,
      })
      .catch(async (error: unknown) => {
        // Con un «no» de Banco no queda nada pendiente. Con cualquier otro fallo el intento se queda:
        // puede haberse cobrado sin llegar la respuesta, y `settleIntents` lo comprueba después.
        const isRefused = error instanceof LumenError;
        if (isRefused && !(await this.ctx.wallet.findCharge(ownerId, input.idempotencyKey))) {
          await this.ctx.db
            .delete(orderIntents)
            .where(and(eq(orderIntents.id, id), isNull(orderIntents.voidedAt)));
        }
        throw error;
      });
    try {
      await this.ctx.db.transaction(async (tx) => {
        const [live] = await tx
          .delete(orderIntents)
          .where(and(eq(orderIntents.id, id), isNull(orderIntents.voidedAt)))
          .returning();
        // Ya lo ha guardado otra petición igual, o se está devolviendo: aquí no hay pedido que hacer.
        if (!live) throw new LumenError('CONFLICT');
        if (group) await this.groups.hold(tx, group.id, ownerId, group.paysFee);
        // El local puede haber cerrado para siempre mientras se cobraba: nadie vería el pedido.
        const [venue] = await tx
          .select({ id: restaurants.id })
          .from(restaurants)
          .where(and(eq(restaurants.id, restaurant.id), LISTED))
          .for('share');
        if (!venue) throw new LumenError('CONFLICT');
        await this.assertServed(tx, menu);
        await tx.insert(orders).values({
          id,
          ownerId,
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          groupId: group?.id ?? null,
          mode,
          address: mode === 'domicilio' ? (group?.address ?? input.address) : '',
          instructions: input.instructions,
          contactless: input.contactless,
          subtotalCents,
          deliveryFeeCents,
          totalCents,
          prepMinutes: restaurant.prepMinutes,
          paymentId: payment.id,
          idempotencyKey: input.idempotencyKey,
          createdAt,
        });
        await tx.insert(orderItems).values(lines.map((line) => ({ ...line, orderId: id })));
      });
    } catch (error) {
      // Anular espera a la otra petición igual que esté guardando el pedido de este cobro.
      await this.voidIntent(id);
      const other = await this.byKey(ownerId, input.idempotencyKey);
      if (other) {
        await this.dropIntent(id);
        return this.get(ownerId, other.id);
      }
      // Cobrado y sin pedido: se devuelve el dinero antes de avisar del fallo. Si la devolución
      // tampoco sale, `settleIntents` la repite.
      await this.giveBack(intent, { id: payment.id, amountCents: totalCents });
      throw error;
    }
    return this.get(ownerId, id);
  }

  /** Pedir y cancelar gratis en bucle llenaría la cocina de pedidos que nadie va a recoger (R4A-01). */
  private async assertServes(ownerId: string, restaurantId: string): Promise<void> {
    const since = new Date(this.ctx.clock.now().getTime() - DAY_MS);
    const cancelled = await this.ctx.db.$count(
      orders,
      and(
        eq(orders.ownerId, ownerId),
        eq(orders.restaurantId, restaurantId),
        eq(orders.rejected, false),
        gt(orders.cancelledAt, since),
      ),
    );
    if (cancelled >= ORDERS_CANCELLED_MAX) throw new LumenError('LIMIT_REACHED');
  }

  /** Mientras se cobraba, ningún plato se ha retirado ni ha cambiado de alérgenos. */
  private async assertServed(tx: ComidaTx, menu: DishRow[]): Promise<void> {
    const ids = menu.map((dish) => dish.id);
    const now = await tx.select().from(dishes).where(inArray(dishes.id, ids)).for('share');
    const isServed = (dish: DishRow) =>
      now.some((row) => row.id === dish.id && row.available && isSameDish(dish, row));
    if (!menu.every(isServed)) throw new LumenError('CONFLICT');
  }

  /**
   * Desde aquí el intento ya no puede ser un pedido. Dice si seguía ahí. No se borra: el cobro de esa
   * clave es para siempre y volver a usarla daría un pedido gratis.
   */
  private async voidIntent(id: string): Promise<boolean> {
    const voided = await this.ctx.db
      .update(orderIntents)
      .set({
        voidedAt: sql`coalesce(${orderIntents.voidedAt}, ${this.ctx.clock.now()})`,
        settledAt: null,
      })
      .where(eq(orderIntents.id, id))
      .returning({ id: orderIntents.id });
    return voided.length > 0;
  }

  /** Un intento cuya clave ya es la de un pedido: no queda nada que cobrar ni que devolver. */
  private async dropIntent(id: string): Promise<void> {
    await this.ctx.db.delete(orderIntents).where(eq(orderIntents.id, id));
  }

  /** Devuelve el cobro de un intento anulado. La clave es la del intento: nunca se devuelve dos veces. */
  private async giveBack(intent: IntentRow, charge: { id: string; amountCents: number }) {
    await this.ctx.wallet
      .refund(intent.ownerId, {
        movementId: charge.id,
        amountCents: charge.amountCents,
        idempotencyKey: intent.id,
      })
      .catch((error: unknown) => {
        // Ya se devolvió con la clave de otro intento, de cuando se borraban al anularse (R3B-04).
        if (!(error instanceof LumenError && error.code === 'CONFLICT')) throw error;
      });
    await this.ctx.db
      .update(orderIntents)
      .set({ settledAt: this.ctx.clock.now() })
      .where(eq(orderIntents.id, intent.id));
  }

  /**
   * Devuelve los cobros que se quedaron sin pedido porque el servidor se paró a medias (EST-40).
   * Se llama cada hora.
   */
  async settleIntents(): Promise<number> {
    const now = this.ctx.clock.now().getTime();
    const stale = await this.ctx.db
      .select()
      .from(orderIntents)
      .where(
        and(
          isNull(orderIntents.settledAt),
          lt(orderIntents.createdAt, new Date(now - INTENT_GRACE_MS)),
        ),
      );
    return eachOrFail(stale, (row) => this.settleIntent(row));
  }

  /** Primero se anula y después se mira el cobro: así un pago que llega a la vez no se pierde. */
  private async settleIntent(row: IntentRow): Promise<void> {
    // Si ya no está, un reintento lo acaba de convertir en pedido.
    if (!(await this.voidIntent(row.id))) return;
    // Lo dejó un segundo envío del mismo pago: el cobro es del pedido, y devolverlo sería regalarlo.
    if (await this.byKey(row.ownerId, row.idempotencyKey)) return this.dropIntent(row.id);
    const charge = await this.ctx.wallet.findCharge(row.ownerId, row.idempotencyKey);
    if (charge) return this.giveBack(row, charge);
    const now = this.ctx.clock.now();
    if (row.voidedAt && now.getTime() - row.voidedAt.getTime() > LATE_CHARGE_MS) {
      await this.ctx.db
        .update(orderIntents)
        .set({ settledAt: now })
        .where(eq(orderIntents.id, row.id));
    }
  }

  /** Con el pedido y su grupo bloqueados: deja escrito que ya no sigue y qué envíos se devuelven. */
  private async markGone(
    tx: ComidaTx,
    row: OrderRow,
    change: Partial<OrderRow>,
  ): Promise<[OrderRow, OrderRow[]]> {
    const [gone] = await tx.update(orders).set(change).where(eq(orders.id, row.id)).returning();
    return [gone!, row.groupId ? await this.groups.releaseFee(tx, row.groupId) : []];
  }

  /** Escribe que un pedido no sigue y, ya guardado, devuelve lo suyo y los envíos que toquen. */
  private async giveUp(write: (tx: ComidaTx) => Promise<[OrderRow, OrderRow[]]>): Promise<void> {
    const [row, fees] = await this.ctx.db.transaction(write);
    await this.refunds.feesNow(fees);
    if (row.refundCents > 0 && !row.refundId) await this.refunds.now(row);
  }

  /**
   * Cancela según la política (COM-38). Primero queda escrito cuánto se devuelve y después se
   * devuelve: si la Cartera falla, `RefundService.settle` lo reintenta. `expectedRefundCents` es lo que la
   * persona ha visto que recuperaría.
   */
  async cancel(ownerId: string, id: string, expectedRefundCents = 0): Promise<Order> {
    await this.giveUp(async (tx) => {
      const row = await lockOwned(tx, ownerId, id);
      if (row.cancelledAt) return [row, []];
      if (row.groupId) await this.groups.lock(tx, row.groupId);
      const feeKept = (await this.groups.feePayers([row], tx)).has(id);
      const now = this.ctx.clock.now();
      const { allowed, refundCents } = cancellationOf(row, now, feeKept);
      if (!allowed) throw new LumenError('CONFLICT');
      // Con la pantalla abierta ha empezado la cocina o ha entrado alguien al grupo: que lo sepa antes.
      if (refundCents < expectedRefundCents) throw new LumenError('CONFLICT');
      return this.markGone(tx, row, { cancelledAt: now, refundCents, feeKept });
    });
    return this.get(ownerId, id);
  }

  /**
   * El restaurante rechaza un pedido que no puede preparar (COM-28): mientras no haya salido de
   * cocina, y devolviéndolo entero. Quien llama ya ha comprobado que el restaurante es suyo.
   */
  async reject(restaurantId: string, id: string): Promise<void> {
    await this.giveUp(async (tx) => {
      const [row] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.restaurantId, restaurantId)))
        .for('update');
      if (!row) throw new LumenError('NOT_FOUND');
      if (row.rejected) return [row, []];
      const now = this.ctx.clock.now();
      // Antes de esperar al grupo: quien libera su envío lo tiene y espera a este pedido (R10A-05).
      if (!rejectable(row, now)) throw new LumenError('CONFLICT');
      if (row.groupId) await this.groups.lock(tx, row.groupId);
      return this.markGone(tx, row, {
        cancelledAt: now,
        refundCents: row.totalCents,
        rejected: true,
      });
    });
  }

  /**
   * Moderación ha cerrado la cuenta de quien pidió. Lo que la cocina no ha empezado se cancela y se
   * devuelve; lo que ya está haciendo llega como siempre: es cosa de minutos y el local ha gastado.
   */
  async cancelUnstarted(ownerId: string): Promise<void> {
    const now = this.ctx.clock.now();
    await this.each(eq(orders.ownerId, ownerId), async (row) => {
      if (statusOf(row, now) === 'recibido') await this.cancel(ownerId, row.id, row.subtotalCents);
    });
  }

  /** Moderación ha cerrado la cuenta de quien lleva el local: lo que no ha salido se devuelve. */
  async rejectUncooked(restaurantId: string): Promise<void> {
    const now = this.ctx.clock.now();
    await this.each(eq(orders.restaurantId, restaurantId), async (row) => {
      if (rejectable(row, now)) await this.reject(restaurantId, row.id);
    });
  }

  /** Los que pueden seguir en marcha. Si uno avanza mientras se mira, ya no hay nada que anular. */
  private async each(which: SQL, work: (row: OrderRow) => Promise<void>): Promise<void> {
    const recent = await this.ctx.db
      .select()
      .from(orders)
      .where(and(which, maybeCooking(this.ctx.clock.now())));
    await eachOrFail(recent, (row) =>
      work(row).catch((error: unknown) => {
        if (!(error instanceof LumenError && error.code === 'CONFLICT')) throw error;
      }),
    );
  }

  /**
   * Con una incidencia sin resolver o una devolución por hacer no hay baja: el dinero volvería a una
   * cuenta que ya no existe (EST-45, RIN-02).
   */
  async assertSettled(ownerId: string): Promise<void> {
    const [owed] = await this.ctx.db
      .select({ id: orders.id })
      .from(orders)
      .leftJoin(issues, eq(issues.orderId, orders.id))
      .where(
        and(
          eq(orders.ownerId, ownerId),
          or(inArray(issues.status, ['revision', 'soporte']), REFUND_DUE),
        ),
      )
      .limit(1);
    if (owed || (await this.isPending(ownerId))) throw new LumenError('ORDERS_OPEN');
  }

  /** Un cobro a medias o un pedido que el restaurante aún puede rechazar: el dinero puede volver. */
  private async isPending(ownerId: string): Promise<boolean> {
    const now = this.ctx.clock.now();
    const intents = await this.ctx.db
      .select()
      .from(orderIntents)
      .where(and(eq(orderIntents.ownerId, ownerId), isNull(orderIntents.settledAt)));
    for (const { voidedAt, idempotencyKey } of intents) {
      // Uno anulado y sin cobro no debe nada.
      if (!voidedAt || (await this.ctx.wallet.findCharge(ownerId, idempotencyKey))) return true;
    }
    const recent = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.ownerId, ownerId), maybeCooking(now)));
    return recent.some((row) => rejectable(row, now));
  }

  /**
   * Baja de quien vende: lo que entró mientras se cerraba la cuenta ya no tiene quien lo prepare ni
   * a quién pagárselo, así que se cancela y se devuelve entero.
   */
  async rejectUnsettled(restaurantIds: string[]): Promise<void> {
    if (!restaurantIds.length) return;
    const rejected = await this.ctx.db
      .update(orders)
      .set({
        cancelledAt: this.ctx.clock.now(),
        refundCents: sql`${orders.totalCents}`,
        rejected: true,
      })
      .where(
        and(
          inArray(orders.restaurantId, restaurantIds),
          isNull(orders.settlementId),
          isNull(orders.cancelledAt),
          eq(orders.refundCents, 0),
        ),
      )
      .returning();
    for (const row of rejected) await this.refunds.now(row);
    const groupIds = new Set(rejected.flatMap((row) => row.groupId ?? []));
    for (const groupId of groupIds) {
      const fees = await this.ctx.db.transaction(async (tx) => {
        await this.groups.lock(tx, groupId);
        return this.groups.releaseFee(tx, groupId);
      });
      await this.refunds.feesNow(fees);
    }
  }

  /**
   * Pasado el plazo, a un pedido terminado le sobran la dirección, las instrucciones y las notas, que
   * suelen hablar de alergias; y a una incidencia decidida, lo que contó cada parte (R5A-02).
   */
  async purgeDetails(): Promise<void> {
    const now = this.ctx.clock.now().getTime();
    const old = this.ctx.db
      .select({ id: orders.id })
      .from(orders)
      .where(lt(orders.createdAt, new Date(now - NOTES_KEPT_DAYS * DAY_MS)));
    const open = this.ctx.db
      .select({ id: issues.orderId })
      .from(issues)
      .where(inArray(issues.status, ['revision', 'soporte']));
    const isDone = (orderId: AnyPgColumn) => and(inArray(orderId, old), notInArray(orderId, open));
    await this.ctx.db
      .update(orders)
      .set({ address: '', instructions: '' })
      .where(and(or(ne(orders.address, ''), ne(orders.instructions, '')), isDone(orders.id)));
    await this.ctx.db
      .update(orderItems)
      .set({ note: '' })
      .where(and(ne(orderItems.note, ''), isDone(orderItems.orderId)));
    await this.ctx.db
      .update(issues)
      .set({ text: '', venueAnswer: '' })
      .where(
        and(
          or(ne(issues.text, ''), ne(issues.venueAnswer, '')),
          inArray(issues.status, ['devuelta', 'denegada']),
          sql`greatest(${issues.createdAt}, ${issues.answeredAt}, ${issues.deniedAt}) < ${new Date(now - CLAIM_HISTORY_DAYS * DAY_MS).toISOString()}::timestamptz`,
        ),
      );
  }

  /** Baja de la cuenta: los pedidos se quedan como tickets, sin dirección ni notas. */
  async purge(ownerId: string): Promise<void> {
    const open = await this.ctx.db
      .select()
      .from(orderIntents)
      .where(and(eq(orderIntents.ownerId, ownerId), isNull(orderIntents.settledAt)));
    for (const intent of open) await this.settleIntent(intent);
    await this.ctx.db.delete(orderIntents).where(eq(orderIntents.ownerId, ownerId));
    const mine = await this.ctx.db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.ownerId, ownerId));
    if (!mine.length) return;
    const ids = mine.map((row) => row.id);
    await this.ctx.db.transaction(async (tx) => {
      await tx.update(orders).set({ address: '', instructions: '' }).where(inArray(orders.id, ids));
      await tx.update(orderItems).set({ note: '' }).where(inArray(orderItems.orderId, ids));
      await tx
        .update(issues)
        .set({ text: '', answer: '', venueAnswer: '' })
        .where(inArray(issues.orderId, ids));
    });
  }

  /** Baja de quien vende: lo que le explicó a soporte de sus clientes. */
  async forgetAnswers(restaurantIds: string[]): Promise<void> {
    const sold = this.ctx.db
      .select({ id: orders.id })
      .from(orders)
      .where(inArray(orders.restaurantId, restaurantIds));
    await this.ctx.db.update(issues).set({ venueAnswer: '' }).where(inArray(issues.orderId, sold));
  }
}
