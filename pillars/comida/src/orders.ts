import {
  CLAIMS_SHOWN,
  AUTO_REFUND_DAYS,
  AUTO_REFUND_MAX_CENTS,
  AUTO_REFUNDS_PER_VENUE,
  CLAIM_HISTORY_DAYS,
  eachOrFail,
  CLAIM_REVIEW_HOURS,
  ISSUE_WINDOW_HOURS,
  LumenError,
  MONEY_MAX_CENTS,
  ORDERS_CANCELLED_MAX,
  ORDERS_SHOWN,
  type MovementPlace,
  type Order,
  type OrderCreate,
  type IssueReason,
  type OrderIssueInput,
  type OrderItem,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  ne,
  notInArray,
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { DAY_MS, HOUR_MS, NOTES_KEPT_DAYS } from './localtime';
import { lockAccount, type ComidaContext, type ComidaTx } from './context';
import type { GroupOrderService } from './groups';
import { takesOrders, type RestaurantService } from './restaurants';
import {
  LISTED,
  dishes,
  issues,
  orderIntents,
  orderItems,
  orders,
  restaurants,
  settlements,
} from './schema';
import { cancellationOf, courierProgress, rejectable, statusOf, timeline } from './timeline';

type OrderRow = typeof orders.$inferSelect;
type DishRow = typeof dishes.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;
type IntentRow = typeof orderIntents.$inferSelect;

/** Lo que se tiene a la vista en los avisos una devolución denegada. */
const DENIED_MS = 30 * 24 * 3600_000;
/** Un cobro sin pedido se da por huérfano pasado este rato: antes puede estar aún en marcha. */
const INTENT_GRACE_MS = 10 * 60_000;
/** Un intento anulado sin cobro se sigue mirando este tiempo, por si el cobro llega tarde. */
const LATE_CHARGE_MS = DAY_MS;

/** Lo que puede tardar en acabar un cobro del que ya se fue quien pagaba (R10A-04). */
const RUNNING_MS = 60_000;

/** Queda algo de este pedido por devolver. */
const REFUND_DUE = or(
  and(gt(orders.refundCents, 0), isNull(orders.refundId)),
  and(isNotNull(orders.feeRefundKey), isNull(orders.feeRefundId)),
);

/** Se puede reclamar un pedido entregado mientras dure el plazo (COM-26). */
function reportable(row: OrderRow, now: Date): boolean {
  const deadline = timeline(row).doneAt.getTime() + ISSUE_WINDOW_HOURS * HOUR_MS;
  return !row.settlementId && statusOf(row, now) === 'entregado' && now.getTime() < deadline;
}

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

/** Lo que se devuelve por una incidencia: todo si no llegó; si no, los platos señalados. */
function claimedCents(
  order: OrderRow,
  issue: { reason: IssueReason; positions: number[] },
  lines: ItemRow[],
): number {
  if (issue.reason === 'no-llego') return order.totalCents;
  return lines
    .filter((line) => issue.positions.includes(line.position))
    .reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);
}

/** El pedido de quien pregunta, bloqueado hasta que acabe la transacción. */
async function lockOwned(tx: ComidaTx, ownerId: string, id: string): Promise<OrderRow> {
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
        mode: row.mode,
        status: statusOf(row, now),
        items: items.filter((item) => item.orderId === row.id).map(itemView),
        address: hidden.has(row.id) ? '' : row.address,
        instructions: row.instructions,
        contactless: row.contactless,
        subtotalCents: row.subtotalCents,
        deliveryFeeCents: row.deliveryFeeCents,
        totalCents: row.totalCents,
        refundedCents: row.refundCents + (row.feeRefundKey ? row.deliveryFeeCents : 0),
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
    if (!takesOrders(restaurant, this.ctx.clock.now())) throw new LumenError('CONFLICT');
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
      if (other) return this.get(ownerId, other.id);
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

  /**
   * Devuelve lo que toca de un pedido cancelado o reclamado. Un pedido solo puede ser una de las dos
   * cosas y la clave es el pedido: nunca se devuelve dos veces.
   */
  private async refund(row: OrderRow): Promise<void> {
    const { id: refundId } = await this.ctx.wallet.refund(row.ownerId, {
      movementId: row.paymentId,
      amountCents: row.refundCents,
      idempotencyKey: row.id,
    });
    await this.ctx.db.update(orders).set({ refundId }).where(eq(orders.id, row.id));
  }

  /** Devuelve el envío que se guardó para un grupo en el que al final no quedó nadie. */
  private async refundFee(row: OrderRow): Promise<void> {
    const { id: feeRefundId } = await this.ctx.wallet.refund(row.ownerId, {
      movementId: row.paymentId,
      amountCents: row.deliveryFeeCents,
      idempotencyKey: row.feeRefundKey!,
    });
    await this.ctx.db.update(orders).set({ feeRefundId }).where(eq(orders.id, row.id));
  }

  /**
   * Cancela según la política (COM-38). Primero queda escrito cuánto se devuelve y después se
   * devuelve: si la Cartera falla, `settleRefunds` lo reintenta. `expectedRefundCents` es lo que la
   * persona ha visto que recuperaría.
   */
  async cancel(ownerId: string, id: string, expectedRefundCents = 0): Promise<Order> {
    const [cancelled, fees] = await this.ctx.db.transaction(async (tx) => {
      const row = await lockOwned(tx, ownerId, id);
      if (row.cancelledAt) return [row, []];
      if (row.groupId) await this.groups.lock(tx, row.groupId);
      const feeKept = (await this.groups.feePayers([row], tx)).has(id);
      const now = this.ctx.clock.now();
      const { allowed, refundCents } = cancellationOf(row, now, feeKept);
      if (!allowed) throw new LumenError('CONFLICT');
      // Con la pantalla abierta ha empezado la cocina o ha entrado alguien al grupo: que lo sepa antes.
      if (refundCents < expectedRefundCents) throw new LumenError('CONFLICT');
      const [updated] = await tx
        .update(orders)
        .set({ cancelledAt: now, refundCents, feeKept })
        .where(eq(orders.id, id))
        .returning();
      return [updated!, row.groupId ? await this.groups.releaseFee(tx, row.groupId) : []];
    });
    await this.refundFeesNow(fees);
    if (cancelled.refundCents > 0 && !cancelled.refundId) await this.refundNow(cancelled);
    return this.get(ownerId, id);
  }

  /**
   * El restaurante rechaza un pedido que no puede preparar (COM-28): mientras no haya salido de
   * cocina, y devolviéndolo entero. Quien llama ya ha comprobado que el restaurante es suyo.
   */
  async reject(restaurantId: string, id: string): Promise<void> {
    const [rejected, fees] = await this.ctx.db.transaction(async (tx) => {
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
      const [updated] = await tx
        .update(orders)
        .set({ cancelledAt: now, refundCents: row.totalCents, rejected: true })
        .where(eq(orders.id, id))
        .returning();
      return [updated!, row.groupId ? await this.groups.releaseFee(tx, row.groupId) : []];
    });
    await this.refundFeesNow(fees);
    if (!rejected.refundId) await this.refundNow(rejected);
  }

  /**
   * Incidencia de un pedido entregado (COM-26). Si falta algo o llegó mal se devuelve lo que
   * costaban esos platos, y queda escrito antes de devolver, como al cancelar. Lo que no se puede
   * devolver a ciegas lo revisa el restaurante y, si hace falta, soporte (SEG-28).
   */
  async report(ownerId: string, id: string, input: OrderIssueInput): Promise<Order> {
    const reported = await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      const row = await lockOwned(tx, ownerId, id);
      const now = this.ctx.clock.now();
      const [already] = await tx.select().from(issues).where(eq(issues.orderId, id));
      if (already || !reportable(row, now)) throw new LumenError('CONFLICT');
      const positions = [...new Set(input.reason === 'no-llego' ? [] : input.items)];
      const lines = await tx.select().from(orderItems).where(eq(orderItems.orderId, id));
      if (positions.some((position) => !lines.some((line) => line.position === position)))
        throw new LumenError('VALIDATION_FAILED');
      const issue = { reason: input.reason, positions };
      const claimed = claimedCents(row, issue, lines);
      const partial = positions.length > 0 && positions.length < lines.length;
      const small = partial && claimed <= AUTO_REFUND_MAX_CENTS;
      const automatic =
        small && !(await this.refundedLately(tx, { ownerId, restaurantId: row.restaurantId }, now));
      const attended = automatic || (await this.isAttended(tx, row.restaurantId));
      await tx.insert(issues).values({
        ...issue,
        orderId: id,
        text: input.text,
        createdAt: now,
        // Quien lleva el local no puede entrar a contestar: esperarle solo retrasa la respuesta.
        status: automatic ? 'devuelta' : attended ? 'revision' : 'soporte',
      });
      if (!automatic) return null;
      const [updated] = await tx
        .update(orders)
        .set({ refundCents: claimed })
        .where(eq(orders.id, id))
        .returning();
      return updated!;
    });
    if (reported) await this.refundNow(reported);
    return this.get(ownerId, id);
  }

  /** El restaurante no es de nadie (los de prueba) o quien lo lleva puede entrar en su cuenta. */
  private async isAttended(tx: ComidaTx, restaurantId: string): Promise<boolean> {
    const [venue] = await tx
      .select({ ownerId: restaurants.ownerId })
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId));
    const ownerId = venue?.ownerId;
    return !ownerId || (await this.ctx.activeAmong([ownerId])).has(ownerId);
  }

  /**
   * Ya se le devolvió algo sin revisar hace poco, o ya se ha hecho varias veces a cuenta de ese
   * restaurante: lo siguiente lo mira antes él.
   */
  private async refundedLately(
    tx: ComidaTx,
    { ownerId, restaurantId }: { ownerId: string; restaurantId: string },
    now: Date,
  ): Promise<boolean> {
    // Los del mismo local van en fila: varias a la vez contarían todas las mismas.
    await lockAccount(tx, restaurantId);
    const recent = await tx
      .select({ ownerId: orders.ownerId })
      .from(issues)
      .innerJoin(orders, eq(orders.id, issues.orderId))
      .where(
        and(
          or(eq(orders.ownerId, ownerId), eq(orders.restaurantId, restaurantId)),
          eq(issues.status, 'devuelta'),
          isNull(issues.answeredAt),
          gt(issues.createdAt, new Date(now.getTime() - AUTO_REFUND_DAYS * DAY_MS)),
        ),
      )
      .limit(AUTO_REFUNDS_PER_VENUE);
    return (
      recent.length >= AUTO_REFUNDS_PER_VENUE || recent.some((claim) => claim.ownerId === ownerId)
    );
  }

  /**
   * Las incidencias en un estado: las del restaurante que las revisa, la cola de soporte o las que
   * soporte denegó hace poco y aún se pueden corregir.
   */
  async claims(
    status: 'revision' | 'soporte' | 'denegada',
    only: { restaurantId?: string; orderId?: string } = {},
  ) {
    const since = new Date(this.ctx.clock.now().getTime() - DENIED_MS);
    const rows = await this.ctx.db
      .select({
        issue: issues,
        order: orders,
        restaurantName: restaurants.name,
        venueOwnerId: restaurants.ownerId,
      })
      .from(issues)
      .innerJoin(orders, eq(orders.id, issues.orderId))
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(
        and(
          eq(issues.status, status),
          status === 'denegada'
            ? and(gt(issues.deniedAt, since), isNull(orders.settlementId))
            : undefined,
          only.restaurantId ? eq(orders.restaurantId, only.restaurantId) : undefined,
          only.orderId ? eq(orders.id, only.orderId) : undefined,
        ),
      )
      // Lo pendiente, lo que más lleva esperando; lo denegado, lo último, que es lo que se corrige.
      .orderBy(status === 'denegada' ? desc(issues.deniedAt) : asc(issues.createdAt))
      .limit(CLAIMS_SHOWN);
    const ids = rows.map(({ order }) => order.id);
    const items = ids.length
      ? await this.ctx.db
          .select()
          .from(orderItems)
          .where(inArray(orderItems.orderId, ids))
          .orderBy(asc(orderItems.position))
      : [];
    return rows.map(({ issue, order, restaurantName, venueOwnerId }) => {
      const lines = items.filter((line) => line.orderId === order.id);
      const { reason, positions } = issue;
      return {
        orderId: order.id,
        /** Quien reclama: el restaurante no lo ve y el equipo ve su nombre. */
        customerId: order.ownerId,
        restaurantId: order.restaurantId,
        restaurantName,
        venueOwnerId,
        reason,
        items: lines
          .filter((line) => reason === 'no-llego' || positions.includes(line.position))
          .map(({ name, quantity }) => ({ name, quantity })),
        totalCents: order.totalCents,
        refundCents: claimedCents(order, issue, lines),
        text: issue.text,
        createdAt: issue.createdAt.toISOString(),
        orderedMode: order.mode,
        orderedAt: order.createdAt.toISOString(),
        venueAnswer: issue.venueAnswer,
        rejectedAt: issue.rejectedAt?.toISOString() ?? null,
        /** Por qué no se devolvió; vacío si no se ha denegado. */
        answer: issue.answer,
      };
    });
  }

  /** Cuántos pedidos y cuántas incidencias llevan últimamente estas cuentas o estos restaurantes. */
  async claimHistory(by: 'ownerId' | 'restaurantId', ids: string[]) {
    const since = new Date(this.ctx.clock.now().getTime() - CLAIM_HISTORY_DAYS * DAY_MS);
    const rows = await this.ctx.db
      .select({ id: orders[by], orders: count(), claims: count(issues.orderId) })
      .from(orders)
      .leftJoin(issues, eq(issues.orderId, orders.id))
      .where(and(inArray(orders[by], ids), gt(orders.createdAt, since)))
      .groupBy(orders[by]);
    const found = new Map(rows.map(({ id, ...history }) => [id, history]));
    return (id: string) => found.get(id) ?? { orders: 0, claims: 0 };
  }

  /** Los «no llegó» de esta persona que soporte no devolvió en el último mes. */
  async denied(ownerId: string): Promise<{ orderId: string; at: Date | null }[]> {
    return this.ctx.db
      .select({ orderId: issues.orderId, at: issues.deniedAt })
      .from(issues)
      .innerJoin(orders, eq(orders.id, issues.orderId))
      .where(
        and(
          eq(orders.ownerId, ownerId),
          gt(issues.deniedAt, new Date(this.ctx.clock.now().getTime() - DENIED_MS)),
        ),
      );
  }

  /**
   * Con un «no llegó» sin resolver o una devolución por hacer no hay baja: el dinero volvería a una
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
      .where(
        and(
          eq(orders.ownerId, ownerId),
          isNull(orders.cancelledAt),
          gt(orders.createdAt, new Date(now.getTime() - DAY_MS)),
        ),
      );
    return recent.some((row) => rejectable(row, now));
  }

  /**
   * Respuesta a una incidencia en revisión. El restaurante (`revision`) devuelve lo reclamado o la
   * pasa a soporte; soporte (`soporte`) lo devuelve o lo deniega. `answer` es el motivo de un «no».
   */
  async answerClaim(
    from: 'revision' | 'soporte',
    orderId: string,
    refund: boolean,
    { restaurantId, answer = '' }: { restaurantId?: string; answer?: string } = {},
  ): Promise<void> {
    const refunded = await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
      if (!row || (restaurantId && row.restaurantId !== restaurantId)) {
        throw new LumenError('NOT_FOUND');
      }
      const [issue] = await tx.select().from(issues).where(eq(issues.orderId, orderId));
      if (issue?.status !== from) throw new LumenError('CONFLICT');
      // Lo ya ingresado al restaurante lo decide soporte: devolverlo sin más saldría dos veces.
      const passes = from === 'revision' && (!refund || !!row.settlementId);
      const next = passes ? 'soporte' : refund ? 'devuelta' : 'denegada';
      const now = this.ctx.clock.now();
      await tx
        .update(issues)
        .set({
          status: next,
          ...(next === 'soporte' && !refund ? { rejectedAt: now, venueAnswer: answer } : {}),
          ...(next === 'devuelta' ? { answeredAt: now } : {}),
          ...(next === 'denegada' ? { deniedAt: now, answer } : {}),
        })
        .where(eq(issues.orderId, orderId));
      if (next !== 'devuelta') return null;
      const lines = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const [updated] = await tx
        .update(orders)
        .set({ refundCents: claimedCents(row, issue, lines) })
        .where(eq(orders.id, orderId))
        .returning();
      return updated!;
    });
    if (refunded) await this.refundNow(refunded);
  }

  /** Soporte vuelve a mirar una que denegó por error, mientras no se le haya pagado al restaurante. */
  async reopenClaim(orderId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
      if (!row) throw new LumenError('NOT_FOUND');
      if (row.settlementId) throw new LumenError('CONFLICT');
      const reopened = await tx
        .update(issues)
        .set({ status: 'soporte', deniedAt: null, answer: '' })
        .where(and(eq(issues.orderId, orderId), eq(issues.status, 'denegada')))
        .returning({ id: issues.orderId });
      if (!reopened.length) throw new LumenError('CONFLICT');
    });
  }

  /**
   * La devolución de algo que ya ha quedado decidido y escrito. Si la Cartera falla ahora, la repite
   * `settleRefunds`: decir que ha fallado haría cancelar o contestar otra vez lo que ya está hecho.
   */
  private async refundNow(row: OrderRow): Promise<void> {
    await this.refund(row).catch(() => undefined);
  }

  private async refundFeesNow(rows: OrderRow[]): Promise<void> {
    for (const row of rows) await this.refundFee(row).catch(() => undefined);
  }

  /**
   * Lo que el restaurante no contesta a tiempo pasa a soporte, y lo de quien ya no puede entrar a
   * contestar, sin esperar. Se llama cada hora.
   */
  async escalateClaims(): Promise<number> {
    const waiting = await this.ctx.db
      .select({ orderId: issues.orderId, ownerId: restaurants.ownerId })
      .from(issues)
      .innerJoin(orders, eq(orders.id, issues.orderId))
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(eq(issues.status, 'revision'));
    const active = await this.ctx.activeAmong([
      ...new Set(waiting.flatMap(({ ownerId }) => ownerId ?? [])),
    ]);
    const unattended = waiting.filter(({ ownerId }) => ownerId && !active.has(ownerId));
    const before = new Date(this.ctx.clock.now().getTime() - CLAIM_REVIEW_HOURS * HOUR_MS);
    const moved = await this.ctx.db
      .update(issues)
      .set({ status: 'soporte' })
      .where(
        and(
          eq(issues.status, 'revision'),
          or(
            lt(issues.createdAt, before),
            inArray(
              issues.orderId,
              unattended.map(({ orderId }) => orderId),
            ),
          ),
        ),
      )
      .returning();
    return moved.length;
  }

  /** Reintenta las devoluciones que quedaron a medias. Se llama cada hora desde el servidor. */
  async settleRefunds(): Promise<number> {
    const pending = await this.ctx.db.select().from(orders).where(REFUND_DUE);
    return eachOrFail(pending, async (row) => {
      if (row.refundCents && !row.refundId) await this.refund(row);
      if (row.feeRefundKey && !row.feeRefundId) await this.refundFee(row);
    });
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
    for (const row of rejected) await this.refundNow(row);
    const groupIds = new Set(rejected.flatMap((row) => row.groupId ?? []));
    for (const groupId of groupIds) {
      const fees = await this.ctx.db.transaction(async (tx) => {
        await this.groups.lock(tx, groupId);
        return this.groups.releaseFee(tx, groupId);
      });
      await this.refundFeesNow(fees);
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
