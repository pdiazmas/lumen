import {
  AUTO_REFUND_DAYS,
  AUTO_REFUND_MAX_CENTS,
  AUTO_REFUNDS_PER_VENUE,
  CLAIM_HISTORY_DAYS,
  historyById,
  CLAIM_REVIEW_HOURS,
  CLAIMS_SHOWN,
  LumenError,
  type IssueReason,
  type Order,
  type OrderIssueInput,
} from '@lumen/contracts';
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, or } from 'drizzle-orm';
import { lockAccount, type ComidaContext, type ComidaTx } from './context';
import { reportable } from './timeline';
import { lockOwned, type OrderService } from './orders';
import type { GroupOrderService } from './groups';
import type { RefundService } from './refunds';
import { issues, orderItems, orders, restaurants } from './schema';
import { DAY_MS, HOUR_MS } from './localtime';

type OrderRow = typeof orders.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;

/** Lo que se tiene a la vista una devolución denegada: en los avisos y para corregirla. */
const DENIED_MS = 30 * DAY_MS;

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

/** Incidencias de los pedidos entregados (COM-26): reclamar, contestar y lo que decide soporte (SEG-28). */
export class ClaimService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly orderService: OrderService,
    private readonly groups: GroupOrderService,
    private readonly refunds: RefundService,
  ) {}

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
        escalatedAt: attended ? null : now,
      });
      if (!automatic) return null;
      const [updated] = await tx
        .update(orders)
        .set({ refundCents: claimed })
        .where(eq(orders.id, id))
        .returning();
      return updated!;
    });
    if (reported) await this.refunds.now(reported);
    return this.orderService.get(ownerId, id);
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
  async list(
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
  async history(by: 'ownerId' | 'restaurantId', ids: string[]) {
    const since = new Date(this.ctx.clock.now().getTime() - CLAIM_HISTORY_DAYS * DAY_MS);
    const rows = await this.ctx.db
      .select({ id: orders[by], orders: count(), claims: count(issues.orderId) })
      .from(orders)
      .leftJoin(issues, eq(issues.orderId, orders.id))
      .where(and(inArray(orders[by], ids), gt(orders.createdAt, since)))
      .groupBy(orders[by]);
    return historyById(rows);
  }

  /** Lo que soporte no le devolvió a esta persona en el último mes. */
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
   * Respuesta a una incidencia en revisión. El restaurante (`revision`) devuelve lo reclamado o la
   * pasa a soporte; soporte (`soporte`) lo devuelve, entero o solo `amountCents`, o lo deniega.
   * `answer` es el motivo de no devolverlo todo.
   */
  async answer(
    from: 'revision' | 'soporte',
    orderId: string,
    refund: boolean,
    {
      restaurantId,
      answer = '',
      amountCents,
    }: { restaurantId?: string; answer?: string; amountCents?: number } = {},
  ): Promise<void> {
    const [refunded, fees] = await this.ctx.db.transaction(async (tx) => {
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
      const lines = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const claimed = claimedCents(row, issue, lines);
      if (amountCents !== undefined && amountCents >= claimed)
        throw new LumenError('VALIDATION_FAILED');
      await tx
        .update(issues)
        .set({
          status: next,
          ...(next === 'soporte' ? { escalatedAt: now } : {}),
          ...(next === 'soporte' && !refund ? { rejectedAt: now, venueAnswer: answer } : {}),
          ...(next === 'devuelta' ? { answeredAt: now } : {}),
          ...(next === 'denegada' ? { deniedAt: now } : {}),
          ...(from === 'soporte' ? { answer } : {}),
        })
        .where(eq(issues.orderId, orderId));
      if (next !== 'devuelta') return [null, []];
      const [updated] = await tx
        .update(orders)
        .set({ refundCents: amountCents ?? claimed })
        .where(eq(orders.id, orderId))
        .returning();
      const whole = updated!.refundCents === row.totalCents;
      if (!row.groupId || issue.reason !== 'no-llego' || !whole) return [updated!, []];
      await this.groups.lock(tx, row.groupId);
      return [updated!, await this.groups.releaseFee(tx, row.groupId)];
    });
    if (refunded) await this.refunds.now(refunded);
    await this.refunds.feesNow(fees);
  }

  /** Soporte vuelve a mirar una que denegó por error, mientras no se le haya pagado al restaurante. */
  async reopen(orderId: string): Promise<void> {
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
   * Lo que el restaurante no contesta a tiempo pasa a soporte, y lo de quien ya no puede entrar a
   * contestar, sin esperar. Se llama cada hora.
   */
  async escalate(): Promise<number> {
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
    const now = this.ctx.clock.now();
    const before = new Date(now.getTime() - CLAIM_REVIEW_HOURS * HOUR_MS);
    const moved = await this.ctx.db
      .update(issues)
      .set({ status: 'soporte', escalatedAt: now })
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
}
