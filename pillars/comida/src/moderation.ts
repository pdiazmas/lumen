import {
  LumenError,
  type CaseEvidence,
  type ModerationEnforcer,
  type ModerationTarget,
} from '@lumen/contracts';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { dishes, foodLists, restaurants, reviews } from './schema';
import { assertUnique, hasTwin } from './twins';

const SHADOWED =
  'Otro restaurante abierto usa este mismo nombre y dirección: comprueba cuál es el de verdad. Si este está retirado, no puede volver hasta que se retire el otro.';

/** Lo que se denuncia, de quién es y qué dice. */
interface Reported {
  accountId: string | null;
  text: string;
  /** El local, si quien denuncia la reseña es quien lo lleva: el equipo tiene que saberlo. */
  sourceId: string | null;
}

/**
 * Lo que Comida hace con las decisiones de moderación (TRV-07). Una reseña y la respuesta del
 * restaurante se retiran por separado, porque son de dos personas. Un local retirado deja de
 * enseñarse, pero lo ya pagado se atiende; una lista retirada se queda para quien la hizo.
 */
export class ComidaModeration implements ModerationEnforcer {
  constructor(private readonly ctx: ComidaContext) {}

  private async mark(target: ModerationTarget, id: string, at: Date | null): Promise<void> {
    const { db } = this.ctx;
    if (target === 'local')
      await db.update(restaurants).set({ removedAt: at }).where(eq(restaurants.id, id));
    if (target === 'lista')
      await db.update(foodLists).set({ removedAt: at }).where(eq(foodLists.id, id));
    if (target === 'resena')
      await db.update(reviews).set({ removedAt: at }).where(eq(reviews.id, id));
    if (target === 'respuesta')
      await db.update(reviews).set({ replyRemovedAt: at }).where(eq(reviews.id, id));
  }

  async restore(target: ModerationTarget, id: string): Promise<void> {
    if (target === 'local') return this.reopen(id);
    await this.mark(target, id, null);
  }

  /**
   * Un local retirado no vuelve mientras otro usa ya su nombre y su dirección: el equipo tiene que
   * comprobar antes cuál es el de verdad y retirar el otro.
   */
  private async reopen(id: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const [venue] = await tx
        .select()
        .from(restaurants)
        .where(and(eq(restaurants.id, id), isNotNull(restaurants.removedAt)))
        .for('update');
      if (!venue) return;
      if (venue.active) await assertUnique(this.ctx, tx, venue);
      await tx.update(restaurants).set({ removedAt: null }).where(eq(restaurants.id, id));
    });
  }

  remove(target: ModerationTarget, id: string): Promise<void> {
    return this.mark(target, id, this.ctx.clock.now());
  }

  private async review(id: string) {
    const [found] = await this.ctx.db
      .select({ row: reviews, place: restaurants.name, venueOwnerId: restaurants.ownerId })
      .from(reviews)
      .innerJoin(restaurants, eq(restaurants.id, reviews.restaurantId))
      .where(eq(reviews.id, id));
    return found;
  }

  /** Un local o una lista compartida: los dos los firma alguien y los ve quien tenga el enlace. */
  private async published(id: string): Promise<{ accountId: string | null; text: string } | null> {
    const [venue] = await this.ctx.db.select().from(restaurants).where(eq(restaurants.id, id));
    if (!venue) {
      const [list] = await this.ctx.db
        .select({ accountId: foodLists.ownerId, text: foodLists.name })
        .from(foodLists)
        .where(and(eq(foodLists.id, id), foodLists.shared));
      return list ?? null;
    }
    const menu = await this.ctx.db
      .select({ name: dishes.name, description: dishes.description })
      .from(dishes)
      .where(and(eq(dishes.restaurantId, id), dishes.available))
      .orderBy(dishes.position);
    const lines = menu.map((dish) => [dish.name, dish.description].filter(Boolean).join(': '));
    const text = [venue.name, venue.address, venue.description, lines.join('\n')];
    return { accountId: venue.ownerId, text: text.filter(Boolean).join('\n\n') };
  }

  /** Otro local abierto usa el nombre y la dirección de este. */
  private async isShadowed(id: string): Promise<boolean> {
    const [venue] = await this.ctx.db.select().from(restaurants).where(eq(restaurants.id, id));
    return !!venue && hasTwin(this.ctx, this.ctx.db, venue);
  }

  /** De una reseña, quien la escribió; de su respuesta, de un local o de una lista, quien los lleva. */
  async ownerOf(target: ModerationTarget, id: string) {
    if (target !== 'resena' && target !== 'respuesta') {
      const found = await this.published(id);
      return found && { accountId: found.accountId };
    }
    const found = await this.review(id);
    if (!found) return null;
    return { accountId: target === 'resena' ? found.row.authorId : found.venueOwnerId };
  }

  async evidence(target: ModerationTarget, id: string, sourceIds: string[]): Promise<CaseEvidence> {
    const none = { mediaIds: [], messages: [], told: [] };
    if (target !== 'resena' && target !== 'respuesta')
      return {
        ...none,
        text: (await this.published(id))?.text ?? null,
        told: (await this.isShadowed(id)) ? [SHADOWED] : [],
      };
    const found = await this.review(id);
    if (!found) return { ...none, text: null };
    const { row, place } = found;
    const byVenue = sourceIds.includes(row.restaurantId);
    const about = `${place} · ${row.stars} de 5 estrellas`;
    if (target === 'respuesta') {
      const asked = row.text ? `${about}. Contesta a: «${row.text}»` : about;
      return { ...none, text: row.reply, about: asked };
    }
    return {
      ...none,
      text: row.text || null,
      about: row.reply ? `${about}. El restaurante contestó: «${row.reply}»` : about,
      told: byVenue ? ['La denuncia el propio restaurante.'] : [],
    };
  }

  /** Lo que se denuncia, si quien denuncia lo ve y no es suyo. */
  reported(target: 'resena' | 'respuesta' | 'local' | 'lista', reporterId: string, id: string) {
    if (target === 'local' || target === 'lista') return this.reportedPlace(reporterId, id);
    return target === 'resena'
      ? this.reportedReview(reporterId, id)
      : this.reportedReply(reporterId, id);
  }

  /** La reseña ajena que se denuncia. */
  private async reportedReview(reporterId: string, id: string): Promise<Reported> {
    const found = await this.review(id);
    const row = found?.row;
    if (!row || row.removedAt || row.deletedAt || row.authorId === reporterId)
      throw new LumenError('NOT_FOUND');
    return {
      accountId: row.authorId,
      text: row.text,
      sourceId: found.venueOwnerId === reporterId ? row.restaurantId : null,
    };
  }

  /** La respuesta de un restaurante, que también puede denunciar quien escribió la reseña. */
  private async reportedReply(reporterId: string, id: string): Promise<Reported> {
    const [row] = await this.ctx.db
      .select({ text: reviews.reply, accountId: restaurants.ownerId })
      .from(reviews)
      .innerJoin(restaurants, eq(restaurants.id, reviews.restaurantId))
      .where(
        and(
          eq(reviews.id, id),
          isNotNull(reviews.reply),
          isNull(reviews.replyRemovedAt),
          isNull(reviews.removedAt),
          isNull(reviews.deletedAt),
        ),
      );
    if (!row || row.accountId === reporterId) throw new LumenError('NOT_FOUND');
    return { accountId: row.accountId, text: row.text!, sourceId: null };
  }

  /** Un local o una lista que lleva otra persona. */
  private async reportedPlace(reporterId: string, id: string): Promise<Reported> {
    const found = await this.published(id);
    if (!found || found.accountId === reporterId) throw new LumenError('NOT_FOUND');
    return { ...found, sourceId: null };
  }
}
