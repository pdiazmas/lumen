import {
  LumenError,
  type CaseEvidence,
  type ModerationEnforcer,
  type ModerationTarget,
} from '@lumen/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { restaurants, reviews } from './schema';

/** Lo que Comida hace con las decisiones de moderación (TRV-07): retirar una reseña y devolverla. */
export class ComidaModeration implements ModerationEnforcer {
  constructor(private readonly ctx: ComidaContext) {}

  private async setRemoved(id: string, removedAt: Date | null): Promise<void> {
    await this.ctx.db.update(reviews).set({ removedAt }).where(eq(reviews.id, id));
  }

  async remove(target: ModerationTarget, id: string): Promise<void> {
    if (target === 'resena') await this.setRemoved(id, this.ctx.clock.now());
  }

  async restore(target: ModerationTarget, id: string): Promise<void> {
    if (target === 'resena') await this.setRemoved(id, null);
  }

  /** De una reseña, quien la escribió; de un restaurante, quien responde de él. */
  async ownerOf(target: ModerationTarget, id: string) {
    const [row] =
      target === 'resena'
        ? await this.ctx.db
            .select({ accountId: reviews.authorId })
            .from(reviews)
            .where(eq(reviews.id, id))
        : await this.ctx.db
            .select({ accountId: restaurants.ownerId })
            .from(restaurants)
            .where(eq(restaurants.id, id));
    return row ?? null;
  }

  async evidence(_target: ModerationTarget, id: string): Promise<CaseEvidence> {
    const [found] = await this.ctx.db
      .select({ row: reviews, place: restaurants.name })
      .from(reviews)
      .innerJoin(restaurants, eq(restaurants.id, reviews.restaurantId))
      .where(eq(reviews.id, id));
    const row = found?.row;
    // La respuesta del restaurante se retira con la reseña: quien decide tiene que verla.
    const text = row && [row.text, row.reply && `Respuesta: ${row.reply}`].filter(Boolean);
    return {
      text: text?.join('\n\n') || null,
      ...(found ? { about: `${found.place} · ${found.row.stars} de 5 estrellas` } : {}),
      ...{ mediaIds: [], messages: [], told: [] },
    };
  }

  /** De quién es la reseña ajena que se denuncia, y qué dice. */
  async reportedReview(
    reporterId: string,
    id: string,
  ): Promise<{ accountId: string; text: string }> {
    const [row] = await this.ctx.db
      .select({ accountId: reviews.authorId, text: reviews.text })
      .from(reviews)
      .where(and(eq(reviews.id, id), isNull(reviews.removedAt), isNull(reviews.deletedAt)));
    if (!row || row.accountId === reporterId) throw new LumenError('NOT_FOUND');
    return row;
  }
}
