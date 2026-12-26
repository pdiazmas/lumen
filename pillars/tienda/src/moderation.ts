import {
  LumenError,
  type CaseEvidence,
  type ModerationEnforcer,
  type ModerationTarget,
  type ProductReport,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { eq, inArray } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { products, reports, reviews, shops } from './schema';

/** Lo que la Tienda hace con las decisiones de moderación (TRV-07): retirar un producto o una opinión y devolverlos. */
export class TiendaModeration implements ModerationEnforcer {
  constructor(private readonly ctx: TiendaContext) {}

  private async mark(target: ModerationTarget, id: string, removedAt: Date | null): Promise<void> {
    if (target === 'producto')
      await this.ctx.db.update(products).set({ removedAt }).where(eq(products.id, id));
    if (target === 'resena')
      await this.ctx.db.update(reviews).set({ removedAt }).where(eq(reviews.id, id));
  }

  remove(target: ModerationTarget, id: string): Promise<void> {
    return this.mark(target, id, this.ctx.clock.now());
  }

  restore(target: ModerationTarget, id: string): Promise<void> {
    return this.mark(target, id, null);
  }

  private async product(id: string) {
    const [row] = await this.ctx.db
      .select({ product: products, sellerId: shops.ownerId })
      .from(products)
      .innerJoin(shops, eq(shops.id, products.shopId))
      .where(eq(products.id, id));
    return row;
  }

  private async review(id: string) {
    const [row] = await this.ctx.db.select().from(reviews).where(eq(reviews.id, id));
    return row;
  }

  /** De una opinión, quien la escribió; de un producto o de una tienda (`cuenta`), quien vende. */
  async ownerOf(target: ModerationTarget, id: string) {
    if (target === 'resena') {
      const row = await this.review(id);
      return row ? { accountId: row.authorId } : null;
    }
    if (target === 'cuenta') {
      const [shop] = await this.ctx.db
        .select({ accountId: shops.ownerId })
        .from(shops)
        .where(eq(shops.id, id));
      return shop ?? null;
    }
    const row = await this.product(id);
    return row ? { accountId: row.sellerId } : null;
  }

  async evidence(target: ModerationTarget, id: string, sourceIds: string[]): Promise<CaseEvidence> {
    if (target === 'resena') {
      const review = await this.review(id);
      const about = review && (await this.product(review.productId))?.product.name;
      return {
        text: review?.text ?? null,
        ...(review ? { about: `${about} · ${review.stars} de 5 estrellas` } : {}),
        ...{ mediaIds: [], messages: [], told: [] },
      };
    }
    const [row, told] = await Promise.all([
      this.product(id),
      sourceIds.length
        ? this.ctx.db
            .select({ text: reports.text })
            .from(reports)
            .where(inArray(reports.id, sourceIds))
        : [],
    ]);
    return {
      text: row ? `${row.product.name}\n\n${row.product.description}` : null,
      mediaIds: row?.product.photoIds ?? [],
      messages: [],
      told: told.flatMap(({ text }) => text || []),
    };
  }

  /** Guarda la denuncia de un producto ajeno, una por persona, y dice de quién es. */
  async report(
    reporterId: string,
    productId: string,
    input: ProductReport,
  ): Promise<{ id: string; sellerId: string }> {
    const row = await this.product(productId);
    if (!row?.sellerId || row.sellerId === reporterId) throw new LumenError('NOT_FOUND');
    const [report] = await this.ctx.db
      .insert(reports)
      .values({ id: uuidv7(), productId, reporterId, ...input, createdAt: this.ctx.clock.now() })
      .onConflictDoUpdate({ target: [reports.productId, reports.reporterId], set: input })
      .returning({ id: reports.id });
    return { id: report!.id, sellerId: row.sellerId };
  }

  /** De quién es la opinión ajena que se denuncia, y qué dice. */
  async reportedReview(
    reporterId: string,
    id: string,
  ): Promise<{ accountId: string; text: string }> {
    const row = await this.review(id);
    if (!row || row.removedAt || row.authorId === reporterId) throw new LumenError('NOT_FOUND');
    return { accountId: row.authorId, text: row.text };
  }

  async purge(reporterId: string): Promise<void> {
    await this.ctx.db
      .update(reports)
      .set({ reporterId: null })
      .where(eq(reports.reporterId, reporterId));
  }
}
