import { LumenError, type ProductReviewInput, type ProductReviews } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gte, isNull, or, sql } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { orderItems, orders, products, reviews } from './schema';
import { deliveryOf } from './status';

const SHOWN = 30;

/** Opiniones verificadas: solo de quien ha recibido el producto y no ha cancelado su pedido. */
export class ProductReviewService {
  constructor(private readonly ctx: TiendaContext) {}

  /** Los pedidos que recibió con este producto, tal como es ahora. */
  private async received(accountId: string, productId: string) {
    const rows = await this.ctx.db
      .select({ order: orders })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(
        and(
          eq(orders.buyerId, accountId),
          eq(orderItems.productId, productId),
          isNull(orders.cancelledAt),
          or(isNull(products.reviewedSince), gte(orders.createdAt, products.reviewedSince)),
        ),
      );
    const now = this.ctx.clock.now();
    return rows.map((row) => row.order).filter((order) => deliveryOf(order, now));
  }

  /** La que moderación le retiró no se puede cambiar por otra. */
  private async wasRemoved(authorId: string, productId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ removedAt: reviews.removedAt })
      .from(reviews)
      .where(and(eq(reviews.productId, productId), eq(reviews.authorId, authorId)));
    return Boolean(row?.removedAt);
  }

  /** La propia va la primera, para encontrarla y cambiarla. */
  async list(viewerId: string, productId: string): Promise<ProductReviews> {
    const [rows, received, removed] = await Promise.all([
      this.ctx.db
        .select({ review: reviews })
        .from(reviews)
        .innerJoin(products, eq(products.id, reviews.productId))
        .where(
          and(
            eq(reviews.productId, productId),
            isNull(products.removedAt),
            isNull(reviews.removedAt),
            or(isNull(products.reviewedSince), gte(reviews.updatedAt, products.reviewedSince)),
          ),
        )
        .orderBy(desc(sql`${reviews.authorId} = ${viewerId}`), desc(reviews.updatedAt))
        .limit(SHOWN),
      this.received(viewerId, productId),
      this.wasRemoved(viewerId, productId),
    ]);
    const active = await this.ctx.people.active(rows.map(({ review }) => review.authorId));
    const visible = rows.filter(
      ({ review: { authorId } }) => authorId === viewerId || active.has(authorId),
    );
    return {
      canReview: received.length > 0 && !removed,
      reviews: visible.map(({ review }) => ({
        id: review.id,
        stars: review.stars,
        text: review.text,
        mine: review.authorId === viewerId,
        returned: review.returned,
        updatedAt: review.updatedAt.toISOString(),
      })),
    };
  }

  /** Una por persona y producto: escribir otra cambia la que había. Dice cuál es. */
  async save(authorId: string, productId: string, input: ProductReviewInput): Promise<string> {
    const received = await this.received(authorId, productId);
    if (!received.length || (await this.wasRemoved(authorId, productId)))
      throw new LumenError('FORBIDDEN');
    const change = {
      ...input,
      returned: received.every((order) => order.returnedAt),
      updatedAt: this.ctx.clock.now(),
    };
    const [saved] = await this.ctx.db
      .insert(reviews)
      .values({ id: uuidv7(), productId, authorId, ...change })
      .onConflictDoUpdate({ target: [reviews.productId, reviews.authorId], set: change })
      .returning({ id: reviews.id });
    return saved!.id;
  }

  /** La que retiró moderación se queda como está: borrarla dejaría publicarla otra vez. */
  async remove(authorId: string, productId: string): Promise<void> {
    await this.ctx.db
      .delete(reviews)
      .where(
        and(
          eq(reviews.authorId, authorId),
          eq(reviews.productId, productId),
          isNull(reviews.removedAt),
        ),
      );
  }
}
