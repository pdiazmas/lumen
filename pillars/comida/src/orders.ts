import {
  AUTO_REFUND_DAYS,
  CLAIM_REVIEW_HOURS,
  ISSUE_WINDOW_HOURS,
  LumenError,
  MONEY_MAX_CENTS,
  type Order,
  type OrderCreate,
  type IssueReason,
  type OrderIssueInput,
  type OrderItem,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { lockAccount, type ComidaContext, type ComidaDb, type ComidaTx } from './context';
import type { GroupOrderService } from './groups';
import { takesOrders, type RestaurantService } from './restaurants';
import {
  dishes,
  groupOrders,
  issues,
  orderIntents,
  orderItems,
  orders,
  restaurants,
} from './schema';
import { cancellationOf, courierProgress, statusOf, timeline } from './timeline';

type OrderRow = typeof orders.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;
type IntentRow = typeof orderIntents.$inferSelect;

/** Pedidos que se enseñan en la lista: los últimos. */
const ORDERS_SHOWN = 50;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Incidencias que caben en una cola. */
const CLAIMS_MAX = 50;
/** Un cobro sin pedido se da por huérfano pasado este rato: antes puede estar aún en marcha. */
const INTENT_GRACE_MS = 10 * 60_000;
/** Un intento anulado se recuerda este tiempo, para que su clave no sirva para otro pedido. */
const VOIDED_INTENT_MS = 30 * DAY_MS;
/** Ningún pedido sigue en marcha pasado este rato: cocina, reparto y recogida caben de sobra. */
const LIVE_MS = 6 * HOUR_MS;

/** Se puede reclamar un pedido entregado mientras dure el plazo (COM-26). */
function reportable(row: OrderRow, now: Date): boolean {
  const deadline = timeline(row).doneAt.getTime() + ISSUE_WINDOW_HOURS * HOUR_MS;
  return !row.settlementId && statusOf(row, now) === 'entregado' && now.getTime() < deadline;
}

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

/** Grupos con más de una parte viva: si una se cancela, el reparto se hace igual. */
async function sharedGroups(db: ComidaDb | ComidaTx, rows: OrderRow[]): Promise<Set<string>> {
  const ids = [...new Set(rows.flatMap((row) => row.groupId ?? []))];
  if (!ids.length) return new Set();
  const found = await db
    .select({ id: orders.groupId })
    .from(orders)
    .where(and(inArray(orders.groupId, ids), isNull(orders.cancelledAt)))
    .groupBy(orders.groupId)
    .having(sql`count(*) > 1`);
  return new Set(found.flatMap((group) => group.id ?? []));
}

/** El restaurante puede rechazar un pedido hasta que sale de cocina. */
export function rejectable(row: OrderRow, now: Date): boolean {
  const status = statusOf(row, now);
  return status === 'recibido' || status === 'en-cocina';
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
    const itemView = (item: ItemRow): OrderItem => ({
      name: item.name,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      note: item.note,
      dishId: stillThere.has(item.dishId) ? item.dishId : null,
    });
    const shared = await sharedGroups(this.ctx.db, rows);
    const now = this.ctx.clock.now();
    return rows.map((row) => {
      const { acceptedAt, readyAt, etaAt } = timeline(row);
      const issue = issueOf.get(row.id);
      const progress = courierProgress(row, now);
      return {
        id: row.id,
        restaurantId: row.restaurantId,
        restaurantName: row.restaurantName,
        mode: row.mode,
        status: statusOf(row, now),
        items: items.filter((item) => item.orderId === row.id).map(itemView),
        address: row.address,
        instructions: row.instructions,
        contactless: row.contactless,
        subtotalCents: row.subtotalCents,
        deliveryFeeCents: row.deliveryFeeCents,
        totalCents: row.totalCents,
        refundedCents: row.refundCents,
        acceptedAt: acceptedAt.toISOString(),
        readyAt: readyAt.toISOString(),
        etaAt: etaAt.toISOString(),
        cancellation: cancellationOf(row, now, shared.has(row.groupId ?? '')),
        issue: issue
          ? {
              reason: issue.reason,
              refundCents: row.refundCents,
              createdAt: issue.createdAt.toISOString(),
              ...(issue.status === 'devuelta' ? {} : { status: issue.status }),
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

  async list(ownerId: string, limit = ORDERS_SHOWN): Promise<Order[]> {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(eq(orders.ownerId, ownerId))
      .orderBy(desc(orders.id))
      .limit(limit);
    return this.view(rows);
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
    if (repeated) return this.get(ownerId, repeated.id);
    const restaurant = await this.restaurants.row(input.restaurantId);
    // Quien lleva el local no se compra a sí mismo: serían ventas y reembolsos inventados.
    if (restaurant.ownerId === ownerId) throw new LumenError('FORBIDDEN');
    // En un pedido de grupo la forma de entrega y la dirección son las del grupo (COM-14).
    const group = input.groupId ? await this.groups.joinable(input.groupId, restaurant.id) : null;
    const mode = group?.mode ?? input.mode;
    const offered = mode === 'domicilio' ? restaurant.delivery : restaurant.pickup;
    if (!offered) throw new LumenError('VALIDATION_FAILED');
    if (!takesOrders(restaurant, this.ctx.clock.now())) throw new LumenError('CONFLICT');
    const menu = await this.restaurants.dishRows(
      restaurant.id,
      input.items.map((item) => item.dishId),
    );
    const dishOf = new Map(menu.map((dish) => [dish.id, dish]));
    // Un plato que no es de este restaurante o ya no está: el carrito está desfasado.
    if (input.items.some((item) => !dishOf.has(item.dishId))) throw new LumenError('CONFLICT');
    const lines = input.items.map(({ seen, ...item }, position) => {
      const dish = dishOf.get(item.dishId)!;
      // Los alérgenos han cambiado desde que la persona los vio: tiene que verlos antes de pagar.
      const changed =
        seen &&
        !(sameValues(seen.allergens, dish.allergens) && sameValues(seen.traces, dish.traces));
      if (changed) throw new LumenError('CONFLICT');
      return { ...item, position, name: dish.name, unitPriceCents: dish.priceCents };
    });
    const subtotalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
    const paysFee = mode === 'domicilio' && (group?.paysFee ?? true);
    const deliveryFeeCents = paysFee ? restaurant.deliveryFeeCents : 0;
    const totalCents = subtotalCents + deliveryFeeCents;
    if (totalCents > MONEY_MAX_CENTS) throw new LumenError('VALIDATION_FAILED');
    // La carta ha cambiado desde que la persona vio el total: no se cobra otro importe.
    if (totalCents !== input.expectedTotalCents) throw new LumenError('CONFLICT');

    const createdAt = this.ctx.clock.now();
    const intent = await this.intend(ownerId, input.idempotencyKey, createdAt);
    const { id } = intent;
    // Si el cobro falla, el intento se queda: puede haberse cobrado sin llegar la respuesta, y
    // `settleIntents` lo comprueba después.
    const payment = await this.ctx.wallet.charge(ownerId, {
      amountCents: totalCents,
      merchant: restaurant.name,
      idempotencyKey: input.idempotencyKey,
    });
    try {
      await this.ctx.db.transaction(async (tx) => {
        const [alive] = await tx
          .delete(orderIntents)
          .where(and(eq(orderIntents.id, id), isNull(orderIntents.voidedAt)))
          .returning();
        // Otra petición igual ya lo ha guardado, o lo ha dado por perdido y lo está devolviendo.
        if (!alive) throw new LumenError('CONFLICT');
        if (group) await this.groups.hold(tx, group.id, group.paysFee);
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
        await tx.insert(orderItems).values(
          lines.map(({ position, dishId, name, unitPriceCents, quantity, note }) => ({
            orderId: id,
            position,
            dishId,
            name,
            unitPriceCents,
            quantity,
            note,
          })),
        );
      });
    } catch (error) {
      // Dos peticiones iguales a la vez: la otra ya ha guardado el pedido de este cobro.
      const other = await this.byKey(ownerId, input.idempotencyKey);
      if (other) {
        await this.forget(intent);
        return this.get(ownerId, other.id);
      }
      // Cobrado y sin pedido: se devuelve el dinero antes de avisar del fallo. Si la devolución
      // tampoco sale, `settleIntents` la repite.
      if (await this.void(intent)) {
        await this.giveBack(intent, { id: payment.id, amountCents: totalCents });
      }
      throw error;
    }
    return this.get(ownerId, id);
  }

  /** Deja escrito que se va a cobrar antes de cobrar (EST-40), o recupera el intento de esa clave. */
  private async intend(ownerId: string, key: string, createdAt: Date): Promise<IntentRow> {
    await this.ctx.db
      .insert(orderIntents)
      .values({ id: uuidv7(createdAt.getTime()), ownerId, idempotencyKey: key, createdAt })
      .onConflictDoNothing();
    const [intent] = await this.ctx.db
      .select()
      .from(orderIntents)
      .where(and(eq(orderIntents.ownerId, ownerId), eq(orderIntents.idempotencyKey, key)));
    if (!intent || intent.voidedAt) throw new LumenError('CONFLICT');
    return intent;
  }

  private async forget({ id }: IntentRow): Promise<void> {
    await this.ctx.db.delete(orderIntents).where(eq(orderIntents.id, id));
  }

  /** Anula un intento: desde aquí ya no puede acabar en pedido. `false` si ya acabó en uno. */
  private async void({ id }: IntentRow): Promise<boolean> {
    const voided = await this.ctx.db
      .update(orderIntents)
      .set({ voidedAt: sql`coalesce(${orderIntents.voidedAt}, ${this.ctx.clock.now()})` })
      .where(eq(orderIntents.id, id))
      .returning({ id: orderIntents.id });
    return voided.length > 0;
  }

  /** Devuelve el cobro de un intento anulado. La clave es la del intento: nunca se devuelve dos veces. */
  private async giveBack(intent: IntentRow, charge: { id: string; amountCents: number }) {
    await this.ctx.wallet.refund(intent.ownerId, {
      movementId: charge.id,
      amountCents: charge.amountCents,
      idempotencyKey: intent.id,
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
    await this.ctx.db
      .delete(orderIntents)
      .where(lt(orderIntents.settledAt, new Date(now - VOIDED_INTENT_MS)));
    const stale = await this.ctx.db
      .select()
      .from(orderIntents)
      .where(
        and(
          isNull(orderIntents.settledAt),
          lt(orderIntents.createdAt, new Date(now - INTENT_GRACE_MS)),
        ),
      );
    let refunded = 0;
    for (const row of stale) {
      await this.settleIntent(row).then(
        (done) => (refunded += done ? 1 : 0),
        () => undefined,
      );
    }
    return refunded;
  }

  private async settleIntent(row: IntentRow): Promise<boolean> {
    const charge = (await this.byKey(row.ownerId, row.idempotencyKey))
      ? null
      : await this.ctx.wallet.findCharge(row.ownerId, row.idempotencyKey);
    if (!charge) {
      await this.forget(row);
      return false;
    }
    if (!(await this.void(row))) return false;
    await this.giveBack(row, charge);
    return true;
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

  /**
   * Cancela según la política (COM-38). Primero queda escrito cuánto se devuelve y después se
   * devuelve: si la Cartera falla, `settleRefunds` lo reintenta.
   */
  async cancel(ownerId: string, id: string): Promise<Order> {
    const cancelled = await this.ctx.db.transaction(async (tx) => {
      const row = await lockOwned(tx, ownerId, id);
      if (row.cancelledAt) return row;
      const now = this.ctx.clock.now();
      // Con el grupo bloqueado, dos partes que se cancelan a la vez no se quedan las dos sin envío.
      if (row.groupId) {
        await tx.select().from(groupOrders).where(eq(groupOrders.id, row.groupId)).for('update');
      }
      const shared = await sharedGroups(tx, [row]);
      const { allowed, refundCents } = cancellationOf(row, now, shared.has(row.groupId ?? ''));
      if (!allowed) throw new LumenError('CONFLICT');
      const [updated] = await tx
        .update(orders)
        .set({ cancelledAt: now, refundCents })
        .where(eq(orders.id, id))
        .returning();
      return updated!;
    });
    if (cancelled.refundCents > 0 && !cancelled.refundId) await this.refund(cancelled);
    return this.get(ownerId, id);
  }

  /**
   * El restaurante rechaza un pedido que no puede preparar (COM-28): mientras no haya salido de
   * cocina, y devolviéndolo entero. Quien llama ya ha comprobado que el restaurante es suyo.
   */
  async reject(restaurantId: string, id: string): Promise<void> {
    const rejected = await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.restaurantId, restaurantId)))
        .for('update');
      if (!row) throw new LumenError('NOT_FOUND');
      if (row.rejected) return row;
      const now = this.ctx.clock.now();
      if (!rejectable(row, now)) throw new LumenError('CONFLICT');
      const [updated] = await tx
        .update(orders)
        .set({ cancelledAt: now, refundCents: row.totalCents, rejected: true })
        .where(eq(orders.id, id))
        .returning();
      return updated!;
    });
    if (!rejected.refundId) await this.refund(rejected);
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
      const partial = positions.length > 0 && positions.length < lines.length;
      const automatic = partial && !(await this.refundedLately(tx, ownerId, now));
      await tx.insert(issues).values({
        ...issue,
        orderId: id,
        text: input.text,
        createdAt: now,
        status: automatic ? 'devuelta' : 'revision',
      });
      if (!automatic) return null;
      const [updated] = await tx
        .update(orders)
        .set({ refundCents: claimedCents(row, issue, lines) })
        .where(eq(orders.id, id))
        .returning();
      return updated!;
    });
    if (reported) await this.refund(reported);
    return this.get(ownerId, id);
  }

  /** Ya se le devolvió algo sin revisar hace poco: lo siguiente lo mira antes el restaurante. */
  private async refundedLately(tx: ComidaTx, ownerId: string, now: Date): Promise<boolean> {
    const [recent] = await tx
      .select({ id: issues.orderId })
      .from(issues)
      .innerJoin(orders, eq(orders.id, issues.orderId))
      .where(
        and(
          eq(orders.ownerId, ownerId),
          eq(issues.status, 'devuelta'),
          isNull(issues.answeredAt),
          gt(issues.createdAt, new Date(now.getTime() - AUTO_REFUND_DAYS * DAY_MS)),
        ),
      )
      .limit(1);
    return !!recent;
  }

  /** Las incidencias en un estado: las del restaurante que las revisa o la cola de soporte. */
  async claims(status: 'revision' | 'soporte', restaurantId?: string) {
    const rows = await this.ctx.db
      .select({ issue: issues, order: orders, restaurantName: restaurants.name })
      .from(issues)
      .innerJoin(orders, eq(orders.id, issues.orderId))
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(
        and(
          eq(issues.status, status),
          restaurantId ? eq(orders.restaurantId, restaurantId) : undefined,
        ),
      )
      .orderBy(asc(issues.createdAt))
      .limit(CLAIMS_MAX);
    const ids = rows.map(({ order }) => order.id);
    const items = ids.length
      ? await this.ctx.db
          .select()
          .from(orderItems)
          .where(inArray(orderItems.orderId, ids))
          .orderBy(asc(orderItems.position))
      : [];
    return rows.map(({ issue, order, restaurantName }) => {
      const lines = items.filter((line) => line.orderId === order.id);
      const { reason, positions } = issue;
      return {
        orderId: order.id,
        /** Quien reclama: solo para el registro de accesos del personal, nunca sale del servidor. */
        customerId: order.ownerId,
        restaurantName,
        denied: issue.denied,
        reason,
        items: lines
          .filter((line) => reason === 'no-llego' || positions.includes(line.position))
          .map(({ name, quantity }) => ({ name, quantity })),
        totalCents: order.totalCents,
        refundCents: claimedCents(order, issue, lines),
        text: issue.text,
        createdAt: issue.createdAt.toISOString(),
      };
    });
  }

  /**
   * Respuesta a una incidencia en revisión. El restaurante (`revision`) devuelve lo reclamado o la
   * pasa a soporte; soporte (`soporte`) lo devuelve o lo deniega.
   */
  async answerClaim(
    from: 'revision' | 'soporte',
    orderId: string,
    refund: boolean,
    restaurantId?: string,
  ): Promise<void> {
    const refunded = await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
      if (!row || (restaurantId && row.restaurantId !== restaurantId)) {
        throw new LumenError('NOT_FOUND');
      }
      const [issue] = await tx.select().from(issues).where(eq(issues.orderId, orderId));
      if (issue?.status !== from) throw new LumenError('CONFLICT');
      const next = refund ? 'devuelta' : from === 'revision' ? 'soporte' : 'denegada';
      await tx
        .update(issues)
        .set({
          status: next,
          ...(next === 'soporte' ? { denied: true } : { answeredAt: this.ctx.clock.now() }),
        })
        .where(eq(issues.orderId, orderId));
      if (!refund) return null;
      const lines = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const [updated] = await tx
        .update(orders)
        .set({ refundCents: claimedCents(row, issue, lines) })
        .where(eq(orders.id, orderId))
        .returning();
      return updated!;
    });
    if (refunded) await this.refund(refunded);
  }

  /** Lo que se le ha resuelto a una cuenta sin que lo pidiera en ese momento, para el centro. */
  async resolvedSince(ownerId: string, since: Date) {
    const [rejected, answered] = await Promise.all([
      this.ctx.db
        .select({ id: orders.id, at: orders.cancelledAt })
        .from(orders)
        .where(and(eq(orders.ownerId, ownerId), orders.rejected, gte(orders.cancelledAt, since))),
      this.ctx.db
        .select({ id: issues.orderId, at: issues.answeredAt })
        .from(issues)
        .innerJoin(orders, eq(orders.id, issues.orderId))
        .where(and(eq(orders.ownerId, ownerId), gte(issues.answeredAt, since))),
    ]);
    return { rejected, answered };
  }

  /** Lo que el restaurante no contesta a tiempo pasa a soporte. Se llama cada hora. */
  async escalateClaims(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - CLAIM_REVIEW_HOURS * HOUR_MS);
    const moved = await this.ctx.db
      .update(issues)
      .set({ status: 'soporte' })
      .where(and(eq(issues.status, 'revision'), lt(issues.createdAt, before)))
      .returning();
    return moved.length;
  }

  /** Reintenta las devoluciones que quedaron a medias. Se llama cada hora desde el servidor. */
  async settleRefunds(): Promise<number> {
    const pending = await this.ctx.db
      .select()
      .from(orders)
      .where(and(gt(orders.refundCents, 0), isNull(orders.refundId)));
    // Una devolución que falla no deja sin intentar las demás; se reintenta en la próxima pasada.
    let done = 0;
    for (const row of pending) {
      await this.refund(row).then(
        () => (done += 1),
        () => undefined,
      );
    }
    return done;
  }

  /**
   * Queda dinero de esta persona por resolver: un pedido en marcha, una devolución o una incidencia
   * sin cerrar, o un cobro que aún no ha acabado en pedido.
   */
  async owes(ownerId: string): Promise<boolean> {
    const now = this.ctx.clock.now();
    const recent = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.ownerId, ownerId),
          isNull(orders.cancelledAt),
          gt(orders.createdAt, new Date(now.getTime() - LIVE_MS)),
        ),
      );
    if (recent.some((row) => statusOf(row, now) !== 'entregado')) return true;
    const [refund] = await this.ctx.db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.ownerId, ownerId), gt(orders.refundCents, 0), isNull(orders.refundId)))
      .limit(1);
    if (refund) return true;
    const [claim] = await this.ctx.db
      .select({ id: issues.orderId })
      .from(issues)
      .innerJoin(orders, eq(orders.id, issues.orderId))
      .where(and(eq(orders.ownerId, ownerId), inArray(issues.status, ['revision', 'soporte'])))
      .limit(1);
    if (claim) return true;
    const intents = await this.ctx.db
      .select()
      .from(orderIntents)
      .where(and(eq(orderIntents.ownerId, ownerId), isNull(orderIntents.settledAt)));
    // Un intento sin cobro (faltaba saldo) no debe nada.
    for (const { idempotencyKey } of intents) {
      if (await this.ctx.wallet.findCharge(ownerId, idempotencyKey)) return true;
    }
    return false;
  }

  /** Baja de la cuenta: los pedidos se quedan como tickets, sin dirección ni notas. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .delete(orderIntents)
      .where(and(eq(orderIntents.ownerId, ownerId), isNotNull(orderIntents.settledAt)));
    const mine = await this.ctx.db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.ownerId, ownerId));
    if (!mine.length) return;
    const ids = mine.map((row) => row.id);
    await this.ctx.db.transaction(async (tx) => {
      await tx.update(orders).set({ address: '', instructions: '' }).where(inArray(orders.id, ids));
      await tx.update(orderItems).set({ note: '' }).where(inArray(orderItems.orderId, ids));
      await tx.update(issues).set({ text: '' }).where(inArray(issues.orderId, ids));
    });
  }
}
