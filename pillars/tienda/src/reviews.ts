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

  async list(viewerId: string, productId: string): Promise<ProductReviews> {
    const [rows, canReview] = await Promise.all([
      this.ctx.db
        .select()
        .from(reviews)
        .where(eq(reviews.productId, productId))
        .orderBy(desc(reviews.updatedAt))
        .limit(SHOWN),
      this.received(viewerId, productId),
    ]);
    return {
      canReview,
      reviews: rows.map(({ id, stars, text, authorId, updatedAt }) => ({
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
    if (!(await this.received(authorId, productId))) throw new LumenError('FORBIDDEN');
    const change = { ...input, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(reviews)
      .values({ id: uuidv7(), productId, authorId, ...change })
      .onConflictDoUpdate({ target: [reviews.productId, reviews.authorId], set: change });
  }
}
