import { LumenError, type ProductReviewInput, type ProductReviews } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { orderItems, orders, reviews } from './schema';
import { deliveryOf } from './status';

const SHOWN = 30;

/** Opiniones verificadas: solo de quien ha recibido el producto y no ha cancelado su pedido. */
export class ProductReviewService {
  constructor(private readonly ctx: TiendaContext) {}

  private async received(accountId: string, productId: string): Promise<boolean> {
    const rows = await this.ctx.db
      .select({ order: orders })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .where(
        and(
          eq(orders.buyerId, accountId),
          eq(orderItems.productId, productId),
          isNull(orders.cancelledAt),
        ),
      );
    const now = this.ctx.clock.now();
    return rows.some(({ order }) => deliveryOf(order, now));
  }

  /** La que moderación le retiró no se puede cambiar por otra. */
  private async wasRemoved(authorId: string, productId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ removedAt: reviews.removedAt })
      .from(reviews)
      .where(and(eq(reviews.productId, productId), eq(reviews.authorId, authorId)));
    return Boolean(row?.removedAt);
  }

  async list(viewerId: string, productId: string): Promise<ProductReviews> {
    const [rows, received, removed] = await Promise.all([
      this.ctx.db
        .select()
        .from(reviews)
        .where(and(eq(reviews.productId, productId), isNull(reviews.removedAt)))
        .orderBy(desc(reviews.updatedAt))
        .limit(SHOWN),
      this.received(viewerId, productId),
      this.wasRemoved(viewerId, productId),
    ]);
    const active = await this.ctx.activeAmong(rows.map(({ authorId }) => authorId));
    const visible = rows.filter(({ authorId }) => authorId === viewerId || active.has(authorId));
    return {
      canReview: received && !removed,
      reviews: visible.map(({ id, stars, text, authorId, updatedAt }) => ({
        id,
        stars,
        text,
        mine: authorId === viewerId,
        updatedAt: updatedAt.toISOString(),
      })),
    };
  }

  /** Una por persona y producto: escribir otra cambia la que había. */
  async save(authorId: string, productId: string, input: ProductReviewInput): Promise<void> {
    if (!(await this.received(authorId, productId)) || (await this.wasRemoved(authorId, productId)))
      throw new LumenError('FORBIDDEN');
    const change = { ...input, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(reviews)
      .values({ id: uuidv7(), productId, authorId, ...change })
      .onConflictDoUpdate({ target: [reviews.productId, reviews.authorId], set: change });
  }
}
