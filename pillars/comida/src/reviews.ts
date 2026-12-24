import {
  LumenError,
  type RatingSummary,
  type Review,
  type ReviewInput,
  type ReviewList,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, avg, count, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { localNow } from './localtime';
import { orders, reservations, restaurants, reviews } from './schema';
import { statusOf } from './timeline';

/** Reseñas que se enseñan en la ficha: las últimas. */
const REVIEWS_SHOWN = 30;

/** Reseñas verificadas: solo escribe quien ha recibido un pedido o ha ido con reserva (COM-06). */
export class ReviewService {
  constructor(private readonly ctx: ComidaContext) {}

  /** Media y número de reseñas de cada restaurante que tiene alguna. */
  async summaries(restaurantIds: string[]): Promise<Map<string, RatingSummary>> {
    if (!restaurantIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: reviews.restaurantId, average: avg(reviews.stars), count: count() })
      .from(reviews)
      .where(inArray(reviews.restaurantId, restaurantIds))
      .groupBy(reviews.restaurantId);
    return new Map(
      rows.map((row) => [
        row.id,
        { average: Math.round(Number(row.average) * 10) / 10, count: row.count },
      ]),
    );
  }

  /**
   * Ha comido de este restaurante: un pedido entregado o una reserva que ya ha pasado. Quien lo
   * lleva no cuenta como cliente: no se reseña a sí mismo.
   */
  private async isCustomer(viewerId: string, restaurantId: string): Promise<boolean> {
    const [own] = await this.ctx.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(and(eq(restaurants.id, restaurantId), eq(restaurants.ownerId, viewerId)));
    if (own) return false;
    const now = this.ctx.clock.now();
    const { day, minutes } = localNow(now);
    const [went] = await this.ctx.db
      .select({ id: reservations.id })
      .from(reservations)
      .where(
        and(
          eq(reservations.ownerId, viewerId),
          eq(reservations.restaurantId, restaurantId),
          isNull(reservations.cancelledAt),
          or(
            lt(reservations.day, day),
            and(eq(reservations.day, day), lt(reservations.minutes, minutes)),
          ),
        ),
      )
      .limit(1);
    if (went) return true;
    const ordered = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.ownerId, viewerId), eq(orders.restaurantId, restaurantId)));
    return ordered.some((order) => statusOf(order, now) === 'entregado');
  }

  async list(restaurantId: string, viewerId: string): Promise<ReviewList> {
    const [latest, mine, ratings, canReview] = await Promise.all([
      this.ctx.db
        .select()
        .from(reviews)
        .where(eq(reviews.restaurantId, restaurantId))
        .orderBy(desc(reviews.updatedAt))
        .limit(REVIEWS_SHOWN),
      // La propia va siempre: si no, la app ofrecería escribirla de cero y borraría la respuesta.
      this.ctx.db
        .select()
        .from(reviews)
        .where(and(eq(reviews.restaurantId, restaurantId), eq(reviews.authorId, viewerId))),
      this.summaries([restaurantId]),
      this.isCustomer(viewerId, restaurantId),
    ]);
    const rows = [...latest, ...mine.filter(({ id }) => !latest.some((row) => row.id === id))];
    const view = (row: typeof reviews.$inferSelect): Review => ({
      id: row.id,
      stars: row.stars,
      text: row.text,
      mine: row.authorId === viewerId,
      reply: row.reply,
      updatedAt: row.updatedAt.toISOString(),
    });
    return { rating: ratings.get(restaurantId) ?? null, reviews: rows.map(view), canReview };
  }

  /** Escribe la reseña o cambia la que ya había: una por persona y restaurante. */
  async save(viewerId: string, restaurantId: string, input: ReviewInput): Promise<ReviewList> {
    const [restaurant] = await this.ctx.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(and(eq(restaurants.id, restaurantId), restaurants.active));
    if (!restaurant) throw new LumenError('NOT_FOUND');
    if (!(await this.isCustomer(viewerId, restaurantId))) throw new LumenError('FORBIDDEN');
    const updatedAt = this.ctx.clock.now();
    await this.ctx.db
      .insert(reviews)
      .values({
        id: uuidv7(updatedAt.getTime()),
        restaurantId,
        authorId: viewerId,
        ...input,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: [reviews.restaurantId, reviews.authorId],
        // La respuesta del restaurante contestaba a lo de antes: si la reseña cambia, se quita.
        set: {
          ...input,
          updatedAt,
          reply: sql`case when ${reviews.stars} = ${input.stars} and ${reviews.text} = ${input.text} then ${reviews.reply} end`,
        },
      });
    return this.list(restaurantId, viewerId);
  }

  async remove(viewerId: string, restaurantId: string): Promise<void> {
    await this.ctx.db
      .delete(reviews)
      .where(and(eq(reviews.restaurantId, restaurantId), eq(reviews.authorId, viewerId)));
  }

  /** Las reseñas que ha escrito una cuenta, para su copia de datos. */
  async mine(authorId: string) {
    const rows = await this.ctx.db
      .select({ restaurant: restaurants.name, review: reviews })
      .from(reviews)
      .innerJoin(restaurants, eq(restaurants.id, reviews.restaurantId))
      .where(eq(reviews.authorId, authorId))
      .orderBy(desc(reviews.updatedAt));
    return rows.map(({ restaurant, review: { stars, text, reply, updatedAt } }) => ({
      restaurant,
      stars,
      text,
      reply,
      updatedAt: updatedAt.toISOString(),
    }));
  }

  async purge(authorId: string): Promise<void> {
    await this.ctx.db.delete(reviews).where(eq(reviews.authorId, authorId));
  }
}
