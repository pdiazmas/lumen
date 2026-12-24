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

/** Lo que se puede denunciar en la Tienda. */
export type ReportedKind = Extract<ModerationTarget, 'producto' | 'opinion' | 'tienda'>;

/** Lo denunciado tal como está ahora: de quién es, qué dice y qué enseña. */
interface Reported {
  accountId: string | null;
  text: string;
  photoIds: string[];
}

/** Lo que la Tienda hace con las decisiones de moderación (TRV-07): retirar algo y devolverlo. */
export class TiendaModeration implements ModerationEnforcer {
  constructor(private readonly ctx: TiendaContext) {}

  private async mark(target: ModerationTarget, id: string, removedAt: Date | null): Promise<void> {
    const change = { removedAt };
    if (target === 'producto')
      await this.ctx.db.update(products).set(change).where(eq(products.id, id));
    if (target === 'opinion')
      await this.ctx.db.update(reviews).set(change).where(eq(reviews.id, id));
    if (target === 'tienda') await this.ctx.db.update(shops).set(change).where(eq(shops.id, id));
  }

  remove(target: ModerationTarget, id: string): Promise<void> {
    return this.mark(target, id, this.ctx.clock.now());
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
    if (target === 'opinion') {
      const [row] = await this.ctx.db.select().from(reviews).where(eq(reviews.id, id));
      return row ? { accountId: row.authorId, text: row.text, photoIds: [] } : null;
    }
    const [row] = await this.ctx.db.select().from(shops).where(eq(shops.id, id));
    return row
      ? { accountId: row.ownerId, text: join([row.name, row.description]), photoIds: [] }
      : null;
  }

  /** Cómo es ahora y, si se cambió después de denunciarlo, cómo era. */
  async evidence(target: ModerationTarget, id: string, sourceIds: string[]): Promise<CaseEvidence> {
    const [now, told] = await Promise.all([
      this.find(target, id),
      sourceIds.length
        ? this.ctx.db.select().from(reports).where(inArray(reports.id, sourceIds))
        : [],
    ]);
    const before = told.map((one) => one.snapshot).filter((text) => text !== now?.text);
    return {
      text: join([now?.text, ...before, ...told.map((one) => one.text)]) || null,
      mediaIds: [...new Set([...(now?.photoIds ?? []), ...told.flatMap((one) => one.photoIds)])],
      messages: [],
    };
  }

  /** Guarda la denuncia de algo ajeno, una por persona, con lo que decía entonces, y de quién es. */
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
        snapshot: found.text,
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
  opinion: (reviewId: string) => ({ column: reports.reviewId, value: { reviewId } }),
  tienda: (shopId: string) => ({ column: reports.shopId, value: { shopId } }),
};
