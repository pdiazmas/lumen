import {
  LumenError,
  REEL_ADS_MAX,
  REELS_PER_AD,
  VENUE_ADS_MAX,
  type AdCreate,
  type AdEvent,
  type AdProduct,
  type ReelAds,
  type VenueAds,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, count, desc, eq, gt, inArray, lt, ne, notInArray, or, sql, sum } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { PostService } from './posts';
import { affinityOf, exploration, jitter, NO_TASTE, spread } from './recommendations';
import type { RecommendationService } from './recommendations';
import { shown } from './queries';
import type { SafetyService } from './safety';
import { ads, adViews, posts, profiles } from './schema';
import type { PostRow, Visibility } from './visibility';

const DAY_MS = 24 * 3600_000;
/** Un anuncio no se repite a la misma persona hasta pasado este tiempo. */
const REPEAT_AFTER_MS = DAY_MS;
const RETENTION_DAYS = 90;
const CANDIDATES = 200;

/** Productos por identificador, desde el pilar que los vende: Social no lo conoce (regla 6). */
export type ProductLookup = (ids: string[]) => Promise<AdProduct[]>;

/** Un negocio que se anuncia: qué clase de producto vende y los que tiene hoy a la venta. */
export interface AdVenue {
  id: string;
  kind: AdProduct['kind'];
  products: AdProduct[];
}

type AdRow = typeof ads.$inferSelect;

/** Los productos de unos anuncios, por identificador; faltan los que no están a la venta. */
async function productsOf(rows: AdRow[], lookup: ProductLookup) {
  const found = await lookup([...new Set(rows.map((row) => row.productId))]);
  return new Map(found.map((product) => [product.id, product]));
}

/**
 * Anuncios en Reels (EMP-06): cuáles tocan a cada persona, qué hace con ellos y los de cada
 * negocio. Quien mira nunca ve los suyos, los que ha ocultado ni los que ya ha visto hoy.
 */
export class AdService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly posts: PostService,
    private readonly safety: SafetyService,
    private readonly recommendations: RecommendationService,
  ) {}

  /**
   * Los siguientes anuncios para una persona. Con su permiso (`personalized`) manda lo que le gusta
   * en Social, con las mismas señales que «Para ti»; sin él, el orden no usa nada suyo.
   */
  async forReels(
    viewerId: string,
    { personalized, products }: { personalized: boolean; products: ProductLookup },
  ): Promise<ReelAds> {
    const rows = await this.candidates(viewerId);
    const onSale = await productsOf(
      rows.map((row) => row.ad),
      products,
    );
    const sellable = rows.filter((row) => onSale.has(row.ad.productId));
    const [taste, tags] = personalized
      ? await Promise.all([
          this.recommendations.taste(viewerId),
          this.recommendations.tagsOf(sellable.map((row) => row.post.id)),
        ])
      : [NO_TASTE, new Map<string, string[]>()];
    const day = Math.floor(this.ctx.clock.now().getTime() / DAY_MS);
    const ranked = sellable
      .map(({ ad, post }) => {
        const authorId = post.authorId;
        const fit = affinityOf({ authorId, tags: tags.get(post.id) ?? [] }, taste);
        return { ad, post, authorId, score: fit * exploration(jitter(viewerId, ad.id, day)) };
      })
      .sort((a, b) => b.score - a.score);
    const chosen = spread(ranked).slice(0, REEL_ADS_MAX);
    const views = await this.hydrate(
      viewerId,
      chosen.map((row) => row.post),
    );
    return {
      every: REELS_PER_AD,
      ads: chosen.flatMap(({ ad }) => {
        const post = views.get(ad.postId);
        return post ? [{ id: ad.id, post, product: onSale.get(ad.productId)!, personalized }] : [];
      }),
    };
  }

  /** Apunta lo que una persona hace con un anuncio; lo que haga su dueño no cuenta. */
  async record(viewerId: string, adId: string, event: AdEvent['event']): Promise<void> {
    const [ad] = await this.ctx.db.select().from(ads).where(eq(ads.id, adId));
    if (!ad) throw new LumenError('NOT_FOUND');
    if (ad.ownerId === viewerId) return;
    const now = this.ctx.clock.now();
    const seen = { views: Number(event === 'visto'), opens: Number(event === 'abierto') };
    const hidden = event === 'oculto';
    await this.ctx.db
      .insert(adViews)
      .values({ viewerId, adId, ...seen, hidden, lastAt: now })
      .onConflictDoUpdate({
        target: [adViews.viewerId, adViews.adId],
        set: {
          views: sql`${adViews.views} + ${seen.views}`,
          opens: sql`${adViews.opens} + ${seen.opens}`,
          hidden: sql`${adViews.hidden} or excluded.hidden`,
          lastAt: now,
        },
      });
  }

  /**
   * De qué producto es cada anuncio, solo de los que esta persona ha abierto: es lo que cuenta como
   * venta de un anuncio, y así nadie puede atribuírsela sin haber pasado por él.
   */
  async openedBy(viewerId: string, adIds: string[]): Promise<Map<string, string>> {
    if (!adIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: ads.id, productId: ads.productId })
      .from(ads)
      .innerJoin(adViews, eq(adViews.adId, ads.id))
      .where(and(inArray(ads.id, adIds), eq(adViews.viewerId, viewerId), gt(adViews.opens, 0)));
    return new Map(rows.map((row) => [row.id, row.productId]));
  }

  /** Los anuncios de un negocio y con qué puede hacer otro. */
  async ofVenue(ownerId: string, { id: venueId, kind, products }: AdVenue): Promise<VenueAds> {
    const mine = and(eq(ads.ownerId, ownerId), eq(ads.venueId, venueId));
    const [rows, totals, reels, [profile]] = await Promise.all([
      this.ctx.db
        .select({ ad: ads, post: posts })
        .from(ads)
        .innerJoin(posts, eq(posts.id, ads.postId))
        .where(mine)
        .orderBy(desc(ads.createdAt)),
      this.ctx.db
        .select({ adId: adViews.adId, views: sum(adViews.views), opens: sum(adViews.opens) })
        .from(adViews)
        .innerJoin(ads, eq(ads.id, adViews.adId))
        .where(mine)
        .groupBy(adViews.adId),
      this.ctx.db
        .select()
        .from(posts)
        .where(this.promotable(ownerId, venueId, kind))
        .orderBy(desc(posts.createdAt))
        .limit(VENUE_ADS_MAX),
      this.ctx.db.select().from(profiles).where(eq(profiles.accountId, ownerId)),
    ]);
    const views = await this.hydrate(ownerId, [...rows.map((row) => row.post), ...reels]);
    const byAd = new Map(totals.map((row) => [row.adId, row]));
    const onSale = new Map(products.map((product) => [product.id, product]));
    return {
      ads: rows.flatMap(({ ad }) => {
        const post = views.get(ad.postId);
        const total = byAd.get(ad.id);
        return post
          ? [
              {
                id: ad.id,
                post,
                product: onSale.get(ad.productId) ?? null,
                active: ad.active,
                views: Number(total?.views ?? 0),
                opens: Number(total?.opens ?? 0),
              },
            ]
          : [];
      }),
      reels: reels.flatMap((reel) => views.get(reel.id) ?? []),
      products,
      privateAccount: profile?.private ?? false,
    };
  }

  /** Quien compone los pilares ya ha comprobado que el negocio es suyo. */
  async create(
    ownerId: string,
    { id: venueId, kind, products }: AdVenue,
    { postId, productId }: AdCreate,
  ): Promise<void> {
    if (!products.some((product) => product.id === productId)) throw new LumenError('NOT_FOUND');
    const [post] = await this.ctx.db
      .select({ id: posts.id })
      .from(posts)
      .where(and(eq(posts.id, postId), this.promotable(ownerId, venueId, kind)));
    if (!post) throw new LumenError('NOT_FOUND');
    const [total] = await this.ctx.db
      .select({ n: count() })
      .from(ads)
      .where(and(eq(ads.ownerId, ownerId), eq(ads.venueId, venueId)));
    if ((total?.n ?? 0) >= VENUE_ADS_MAX) throw new LumenError('CONFLICT');
    const created = await this.ctx.db
      .insert(ads)
      .values({
        id: uuidv7(),
        postId,
        ownerId,
        venueId,
        productId,
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing()
      .returning({ id: ads.id });
    if (!created.length) throw new LumenError('CONFLICT');
  }

  async setActive(ownerId: string, adId: string, active: boolean): Promise<void> {
    const changed = await this.ctx.db
      .update(ads)
      .set({ active })
      .where(this.own(ownerId, adId))
      .returning({ id: ads.id });
    if (!changed.length) throw new LumenError('NOT_FOUND');
  }

  /** Quitar el anuncio no borra el reel. */
  async remove(ownerId: string, adId: string): Promise<void> {
    await this.ctx.db.delete(ads).where(this.own(ownerId, adId));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(adViews).where(eq(adViews.viewerId, accountId));
    await this.ctx.db.delete(ads).where(eq(ads.ownerId, accountId));
  }

  async purgeExpired(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - RETENTION_DAYS * DAY_MS);
    await this.ctx.db.delete(adViews).where(lt(adViews.lastAt, before));
  }

  private own(ownerId: string, adId: string) {
    return and(eq(ads.id, adId), eq(ads.ownerId, ownerId));
  }

  /**
   * Reels propios y a la vista. Los de un restaurante, además, con el local etiquetado (SOC-21); la
   * Tienda no tiene etiqueta, porque las versiones ya instaladas no la entenderían.
   */
  private promotable(ownerId: string, venueId: string, kind: AdProduct['kind']) {
    const tag = JSON.stringify({ kind: 'restaurante', id: venueId });
    return and(
      eq(posts.authorId, ownerId),
      eq(posts.reel, true),
      shown(),
      kind === 'plato' ? sql`${posts.lumenTag} @> ${tag}::jsonb` : undefined,
    );
  }

  private async candidates(viewerId: string): Promise<{ ad: AdRow; post: PostRow }[]> {
    const repeatAfter = new Date(this.ctx.clock.now().getTime() - REPEAT_AFTER_MS);
    const resting = this.ctx.db
      .select({ id: adViews.adId })
      .from(adViews)
      .where(
        and(
          eq(adViews.viewerId, viewerId),
          or(eq(adViews.hidden, true), gt(adViews.lastAt, repeatAfter)),
        ),
      );
    return this.ctx.db
      .select({ ad: ads, post: posts })
      .from(ads)
      .innerJoin(posts, eq(posts.id, ads.postId))
      .where(
        and(
          eq(ads.active, true),
          ne(ads.ownerId, viewerId),
          notInArray(ads.id, resting),
          await this.visibility.postFilter(viewerId),
          await this.safety.sensitiveFilter(viewerId),
        ),
      )
      .orderBy(desc(ads.createdAt))
      .limit(CANDIDATES);
  }

  private async hydrate(viewerId: string, rows: PostRow[]) {
    const unique = [...new Map(rows.map((row) => [row.id, row])).values()];
    const views = await this.posts.hydrate(viewerId, unique);
    return new Map(views.map((post) => [post.id, post]));
  }
}
