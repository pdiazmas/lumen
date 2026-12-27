import {
  LumenError,
  type CaseEvidence,
  type ModerationEnforcer,
  type ModerationTarget,
  type OpenedMedia,
  type ProductReport,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { eq, inArray } from 'drizzle-orm';
import type { TiendaContext } from './context';
import type { ShopOrderService } from './orders';
import type { PhotoService } from './photos';
import { products, reports, reviews, shops } from './schema';

/** Lo que se puede denunciar en la Tienda. */
export type ReportedKind = Extract<ModerationTarget, 'producto' | 'resena' | 'tienda'>;

/** Lo denunciado tal como está ahora: de quién es, qué dice, qué enseña y de qué va. */
interface Reported {
  accountId: string | null;
  text: string;
  photoIds: string[];
  about?: string;
}

/** Lo que la Tienda hace con las decisiones de moderación (TRV-07): retirar algo y devolverlo. */
export class TiendaModeration implements ModerationEnforcer {
  constructor(
    private readonly ctx: TiendaContext,
    private readonly photos: PhotoService,
    private readonly orders: ShopOrderService,
  ) {}

  private async mark(target: ModerationTarget, id: string, removedAt: Date | null): Promise<void> {
    const change = { removedAt };
    if (target === 'producto')
      await this.ctx.db.update(products).set(change).where(eq(products.id, id));
    if (target === 'resena')
      await this.ctx.db.update(reviews).set(change).where(eq(reviews.id, id));
    if (target === 'tienda') await this.ctx.db.update(shops).set(change).where(eq(shops.id, id));
  }

  /** Lo retirado tampoco se envía a quien ya lo había comprado. */
  async remove(target: ModerationTarget, id: string): Promise<void> {
    await this.mark(target, id, this.ctx.clock.now());
    if (target === 'producto') await this.orders.cancelUnsent({ productId: id });
    if (target === 'tienda') await this.orders.cancelUnsent({ shopId: id });
  }

  restore(target: ModerationTarget, id: string): Promise<void> {
    return this.mark(target, id, null);
  }

  private async find(target: ModerationTarget, id: string): Promise<Reported | null> {
    if (target === 'producto') {
      const [row] = await this.ctx.db
        .select({ product: products, accountId: shops.ownerId })
        .from(products)
        .innerJoin(shops, eq(shops.id, products.shopId))
        .where(eq(products.id, id));
      if (!row) return null;
      const { name, description, photoIds } = row.product;
      return { accountId: row.accountId, text: join([name, description]), photoIds };
    }
    if (target === 'resena') {
      const [row] = await this.ctx.db
        .select({ review: reviews, product: products.name })
        .from(reviews)
        .innerJoin(products, eq(products.id, reviews.productId))
        .where(eq(reviews.id, id));
      if (!row) return null;
      const { authorId, text, stars } = row.review;
      const about = `${row.product} · ${stars} de 5 estrellas`;
      return { accountId: authorId, text, photoIds: [], about };
    }
    const [row] = await this.ctx.db.select().from(shops).where(eq(shops.id, id));
    return row
      ? { accountId: row.ownerId, text: join([row.name, row.description]), photoIds: [] }
      : null;
  }

  /** De una opinión, quien la escribió; de un producto o de una tienda, quien vende. */
  async ownerOf(target: ModerationTarget, id: string) {
    const found = await this.find(target, id);
    return found && { accountId: found.accountId };
  }

  /** Cómo es ahora y, si se cambió después de denunciarlo, qué enseñaba. */
  async evidence(target: ModerationTarget, id: string, sourceIds: string[]): Promise<CaseEvidence> {
    const [now, told] = await Promise.all([
      this.find(target, id),
      sourceIds.length
        ? this.ctx.db.select().from(reports).where(inArray(reports.id, sourceIds))
        : [],
    ]);
    return {
      text: now?.text || null,
      ...(now?.about ? { about: now.about } : {}),
      mediaIds: [...new Set([...(now?.photoIds ?? []), ...told.flatMap((one) => one.photoIds)])],
      messages: [],
      told: told.flatMap(({ text }) => text || []),
    };
  }

  openEvidence(mediaId: string): Promise<OpenedMedia> {
    return this.photos.openAny(mediaId);
  }

  /** Guarda la denuncia de algo ajeno, una por persona, con lo que enseñaba entonces, y de quién es. */
  async report(
    reporterId: string,
    kind: ReportedKind,
    id: string,
    input: ProductReport,
  ): Promise<{ id: string; accountId: string }> {
    const found = await this.find(kind, id);
    if (!found?.accountId || found.accountId === reporterId) throw new LumenError('NOT_FOUND');
    const { column, value } = REPORTED[kind](id);
    const [report] = await this.ctx.db
      .insert(reports)
      .values({
        id: uuidv7(),
        ...value,
        reporterId,
        ...input,
        photoIds: found.photoIds,
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoUpdate({ target: [column, reports.reporterId], set: input })
      .returning({ id: reports.id });
    return { id: report!.id, accountId: found.accountId };
  }

  async purge(reporterId: string): Promise<void> {
    await this.ctx.db
      .update(reports)
      .set({ reporterId: null })
      .where(eq(reports.reporterId, reporterId));
  }
}

const join = (parts: (string | undefined)[]) => [...new Set(parts.filter(Boolean))].join('\n\n');

/** En qué columna va cada denuncia. */
const REPORTED = {
  producto: (productId: string) => ({ column: reports.productId, value: { productId } }),
  resena: (reviewId: string) => ({ column: reports.reviewId, value: { reviewId } }),
  tienda: (shopId: string) => ({ column: reports.shopId, value: { shopId } }),
};
