import {
  APPEAL_WINDOW_DAYS,
  LumenError,
  type RatingSummary,
  type Review,
  type ReviewInput,
  type ReviewList,
  type ReviewListQuery,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, avg, count, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { DAY_MS, localNow } from './localtime';
import { LISTED, orders, reservations, restaurants, reviews } from './schema';
import { statusOf } from './timeline';

/** Reseñas que se enseñan en la ficha: las últimas. */
const REVIEWS_SHOWN = 30;

const VISIBLE = and(isNull(reviews.removedAt), isNull(reviews.deletedAt));
/** Las que cuentan en la media: también se quitan las de cuentas con una medida. */
const COUNTED = and(VISIBLE, eq(reviews.authorOut, false));

/** Reseñas verificadas: solo escribe quien ha recibido un pedido o ha ido con reserva (COM-06). */
export class ReviewService {
  constructor(private readonly ctx: ComidaContext) {}

  /** Media y número de reseñas de cada restaurante que tiene alguna. */
  async summaries(restaurantIds: string[]): Promise<Map<string, RatingSummary>> {
    if (!restaurantIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: reviews.restaurantId, average: avg(reviews.stars), count: count() })
      .from(reviews)
      .where(and(inArray(reviews.restaurantId, restaurantIds), COUNTED))
      .groupBy(reviews.restaurantId);
    return new Map(
      rows.map((row) => [
        row.id,
        { average: Math.round(Number(row.average) * 10) / 10, count: row.count },
      ]),
    );
  }

  /** Quiénes de esas personas han recibido un pedido: las demás solo tenían mesa (R5A-06). */
  private async received(restaurantId: string, by: { authorId: string }[]): Promise<Set<string>> {
    const authors = by.map(({ authorId }) => authorId);
    const now = this.ctx.clock.now();
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.restaurantId, restaurantId), inArray(orders.ownerId, authors)));
    return new Set(rows.flatMap((row) => (statusOf(row, now) === 'entregado' ? row.ownerId : [])));
  }

  /**
   * Ha comido de este restaurante: un pedido entregado o una reserva que ya ha pasado y a
   * la que, según el local, no faltó. Quien lo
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
          eq(reservations.noShow, false),
          or(
            lt(reservations.day, day),
            and(eq(reservations.day, day), lt(reservations.minutes, minutes)),
          ),
        ),
      )
      .limit(1);
    if (went) return true;
    return (await this.received(restaurantId, [{ authorId: viewerId }])).size > 0;
  }

  /** La que moderación le retiró no se puede cambiar, borrar ni sustituir por otra. */
  private async wasRemoved(authorId: string, restaurantId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ removedAt: reviews.removedAt })
      .from(reviews)
      .where(and(eq(reviews.restaurantId, restaurantId), eq(reviews.authorId, authorId)));
    return Boolean(row?.removedAt);
  }

  /** El local tiene que seguir abierto: cerrado, sus reseñas ya no son de ningún sitio. */
  private async assertOpen(restaurantId: string): Promise<void> {
    const open = and(eq(restaurants.id, restaurantId), LISTED);
    if (!(await this.ctx.db.$count(restaurants, open))) throw new LumenError('NOT_FOUND');
  }

  /** Una medida sobre la cuenta quita sus reseñas de las medias; al levantarla, vuelven. */
  async setAuthorOut(authorId: string, authorOut: boolean): Promise<void> {
    await this.ctx.db.update(reviews).set({ authorOut }).where(eq(reviews.authorId, authorId));
  }

  /**
   * Las reseñas por páginas, la última primero. Con `pending`, solo las que el restaurante no ha
   * contestado: una queja no puede quedar enterrada bajo las que llegan después (R6A-04).
   */
  async list(
    restaurantId: string,
    viewerId: string,
    { before, pending }: ReviewListQuery = {},
  ): Promise<ReviewList> {
    await this.assertOpen(restaurantId);
    const last = sql`(select ${reviews.updatedAt}, ${reviews.id} from ${reviews} where ${reviews.id} = ${before})`;
    const [found, mine, ratings, isCustomer, removed] = await Promise.all([
      this.ctx.db
        .select()
        .from(reviews)
        .where(
          and(
            eq(reviews.restaurantId, restaurantId),
            VISIBLE,
            pending ? isNull(reviews.reply) : undefined,
            before ? sql`(${reviews.updatedAt}, ${reviews.id}) < ${last}` : undefined,
          ),
        )
        .orderBy(desc(reviews.updatedAt), desc(reviews.id))
        .limit(REVIEWS_SHOWN + 1),
      // La propia va siempre: si no, la app ofrecería escribirla de cero y borraría la respuesta.
      this.ctx.db
        .select()
        .from(reviews)
        .where(
          and(eq(reviews.restaurantId, restaurantId), eq(reviews.authorId, viewerId), VISIBLE),
        ),
      this.summaries([restaurantId]),
      this.isCustomer(viewerId, restaurantId),
      this.wasRemoved(viewerId, restaurantId),
    ]);
    const latest = found.slice(0, REVIEWS_SHOWN);
    const rows = pending
      ? latest
      : [...latest, ...mine.filter(({ id }) => !latest.some((row) => row.id === id))];
    const active = await this.ctx.activeAmong(rows.map(({ authorId }) => authorId));
    const visible = rows.filter(({ authorId }) => authorId === viewerId || active.has(authorId));
    const ordered = await this.received(restaurantId, visible);
    const view = (row: typeof reviews.$inferSelect): Review => ({
      id: row.id,
      stars: row.stars,
      text: row.text,
      mine: row.authorId === viewerId,
      reply: row.replyRemovedAt ? null : row.reply,
      updatedAt: row.updatedAt.toISOString(),
      from: ordered.has(row.authorId) ? 'pedido' : 'reserva',
    });
    return {
      rating: ratings.get(restaurantId) ?? null,
      reviews: visible.map(view),
      canReview: isCustomer && !removed,
      ...(found.length > REVIEWS_SHOWN ? { next: latest.at(-1)!.id } : {}),
    };
  }

  /** Escribe la reseña o cambia la que ya había: una por persona y restaurante. */
  async save(viewerId: string, restaurantId: string, input: ReviewInput): Promise<ReviewList> {
    await this.assertOpen(restaurantId);
    if (
      !(await this.isCustomer(viewerId, restaurantId)) ||
      (await this.wasRemoved(viewerId, restaurantId))
    )
      throw new LumenError('FORBIDDEN');
    const updatedAt = this.ctx.clock.now();
    await this.ctx.db
      .insert(reviews)
      .values({
        id: uuidv7(updatedAt.getTime()),
        restaurantId,
        authorId: viewerId,
        ...input,
        updatedAt,
        authorOut: !(await this.ctx.activeAmong([viewerId])).has(viewerId),
      })
      .onConflictDoUpdate({
        target: [reviews.restaurantId, reviews.authorId],
        // La respuesta del restaurante contestaba a lo de antes: si la reseña cambia, se quita.
        set: {
          ...input,
          updatedAt,
          deletedAt: null,
          reply: sql`case when ${reviews.stars} = ${input.stars} and ${reviews.text} = ${input.text} then ${reviews.reply} end`,
        },
      });
    return this.list(restaurantId, viewerId);
  }

  async remove(viewerId: string, restaurantId: string): Promise<void> {
    await this.ctx.db
      .update(reviews)
      .set({ text: '', reply: null, deletedAt: this.ctx.clock.now() })
      .where(and(eq(reviews.restaurantId, restaurantId), eq(reviews.authorId, viewerId), VISIBLE));
  }

  /**
   * Las borradas guardan un tiempo su fila, sin texto, para que escribir otra no la libre de una
   * denuncia; después no queda nada (RED10-09).
   */
  async purgeDeleted(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - APPEAL_WINDOW_DAYS * DAY_MS);
    await this.ctx.db
      .delete(reviews)
      .where(and(lt(reviews.deletedAt, before), isNull(reviews.removedAt)));
  }

  async purge(authorId: string): Promise<void> {
    await this.ctx.db.delete(reviews).where(eq(reviews.authorId, authorId));
  }
}
