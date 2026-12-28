import {
  LumenError,
  type CaseEvidence,
  type ModerationEnforcer,
  type ModerationTarget,
  type OpenedMedia,
  type ProductReport,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import type { TiendaContext } from './context';
import type { CatalogService } from './catalog';
import type { ShopOrderService, SoldOf } from './orders';
import type { PhotoService } from './photos';
import { products, reports, reviews, shops } from './schema';
import { DAY_MS } from './status';

/** Lo que se puede denunciar en la Tienda. */
export type ReportedKind = Extract<ModerationTarget, 'producto' | 'resena' | 'tienda'>;

/** Productos de una tienda denunciada que lee quien decide. */
const PRODUCTS_TOLD = 10;
/** Lo que se guarda la foto denunciada si se da de baja quien denunció o quien vendía. */
const ORPHAN_DAYS = 90;
const REMOVABLE = { producto: products, resena: reviews, tienda: shops };

/** Lo denunciado tal como está ahora: de quién es, qué dice, qué enseña y de qué va. */
interface Reported {
  accountId: string | null;
  text: string;
  photoIds: string[];
  about?: string;
}

/** Lo que la Tienda hace con las decisiones de moderación (TRV-07): retirar algo y devolverlo. */
export class TiendaModeration implements ModerationEnforcer {
  readonly removesOnClose = true;

  constructor(
    private readonly ctx: TiendaContext,
    private readonly catalog: CatalogService,
    private readonly photos: PhotoService,
    private readonly orders: ShopOrderService,
  ) {}

  private async mark(target: ModerationTarget, id: string, removedAt: Date | null): Promise<void> {
    const table = REMOVABLE[target as ReportedKind];
    // Si otra denuncia acaba igual, vale la primera fecha: a quien lo compró ya se le avisó.
    const same = removedAt ? isNull(table.removedAt) : undefined;
    await this.ctx.db
      .update(table)
      .set({ removedAt })
      .where(and(eq(table.id, id), same));
  }

  /** Lo retirado tampoco se envía a quien ya lo había comprado. */
  async remove(target: ModerationTarget, id: string): Promise<void> {
    await this.mark(target, id, this.ctx.clock.now());
    const sold = soldOf(target, id);
    if (sold) await this.orders.cancelUnsent(sold);
  }

  restore(target: ModerationTarget, id: string): Promise<void> {
    return this.mark(target, id, null);
  }

  private async find(target: ModerationTarget, id: string): Promise<Reported | null> {
    if (target === 'producto') {
      const [row] = await this.ctx.db
        .select({ product: products, accountId: shops.ownerId, shop: shops.name })
        .from(products)
        .innerJoin(shops, eq(shops.id, products.shopId))
        .where(eq(products.id, id));
      if (!row) return null;
      const { name, description, photoIds, priceCents, category } = row.product;
      const options = (await this.catalog.variantsOf([id])).map((option) => option.name);
      return {
        accountId: row.accountId,
        text: join([name, description, ...options]),
        photoIds,
        about: `${euros(priceCents)} · ${category} · de ${row.shop}`,
      };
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
    if (!row) return null;
    const text = join([row.name, row.description]);
    return { accountId: row.ownerId, text, photoIds: [], about: await this.aboutShop(id) };
  }

  /** Qué vende una tienda y cómo le van los pedidos: con el nombre solo no se puede decidir. */
  private async aboutShop(shopId: string): Promise<string> {
    const [latest, problems] = await Promise.all([
      this.ctx.db
        .select({ name: products.name, priceCents: products.priceCents })
        .from(products)
        .where(eq(products.shopId, shopId))
        .orderBy(desc(products.createdAt))
        .limit(PRODUCTS_TOLD),
      this.catalog.problemPercent(shopId),
    ]);
    const sells = latest.map(({ name, priceCents }) => `${name} (${euros(priceCents)})`);
    return [
      sells.length ? `Vende: ${sells.join(', ')}` : 'No ha publicado productos',
      problems === null ? 'pocos pedidos recientes' : `${problems} % de pedidos con problemas`,
    ].join(' · ');
  }

  /** De una opinión, quien la escribió; de un producto o de una tienda, quien vende. */
  async ownerOf(target: ModerationTarget, id: string) {
    const found = await this.find(target, id);
    return found && { accountId: found.accountId };
  }

  /** Cómo es ahora y, si se cambió después de denunciarlo, qué enseñaba. */
  async evidence(target: ModerationTarget, id: string, sourceIds: string[]): Promise<CaseEvidence> {
    const sold = soldOf(target, id);
    const [now, cancels, told] = await Promise.all([
      this.find(target, id),
      sold && this.orders.unsent(sold),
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
      ...(cancels?.orders ? { cancels } : {}),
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

  /**
   * Baja de quien denunció: no queda quién ni por qué, pero sí la foto que vio, que hace falta para
   * decidir aunque la tienda la haya cambiado.
   */
  async purge(reporterId: string): Promise<void> {
    const own = eq(reports.reporterId, reporterId);
    await this.ctx.db.delete(reports).where(and(own, eq(reports.photoIds, [])));
    await this.ctx.db.update(reports).set({ reporterId: null, text: '' }).where(own);
  }

  /** Las denuncias de quien se fue, o de una tienda que ya no lleva nadie, no se guardan siempre. */
  async purgeOrphans(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - ORPHAN_DAYS * DAY_MS);
    const gone = this.ctx.db.select({ id: shops.id }).from(shops).where(isNull(shops.ownerId));
    await this.ctx.db
      .delete(reports)
      .where(
        and(
          lt(reports.createdAt, before),
          or(
            isNull(reports.reporterId),
            inArray(reports.shopId, gone),
            inArray(
              reports.productId,
              this.ctx.db
                .select({ id: products.id })
                .from(products)
                .where(inArray(products.shopId, gone)),
            ),
          ),
        ),
      );
  }
}

/** Los pedidos que toca retirar esto; una opinión no toca ninguno. */
const soldOf = (target: ModerationTarget, id: string): SoldOf | null => {
  if (target === 'producto') return { productId: id };
  return target === 'tienda' ? { shopId: id } : null;
};
const euros = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`;
const join = (parts: (string | undefined)[]) => [...new Set(parts.filter(Boolean))].join('\n\n');

/** En qué columna va cada denuncia. */
const REPORTED = {
  producto: (productId: string) => ({ column: reports.productId, value: { productId } }),
  resena: (reviewId: string) => ({ column: reports.reviewId, value: { reviewId } }),
  tienda: (shopId: string) => ({ column: reports.shopId, value: { shopId } }),
};
