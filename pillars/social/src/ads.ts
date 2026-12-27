import {
  AD_ATTRIBUTION_DAYS,
  LumenError,
  REEL_ADS_MAX,
  REELS_PER_AD,
  VENUE_ADS_MAX,
  type AdCreate,
  type AdEvent,
  type AdProduct,
  type OffSale,
  type ReelAds,
  type VenueAd,
  type VenueAds,
  type VenueAdState,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
  sum,
  type SQL,
} from 'drizzle-orm';
import { alias, type PgColumn } from 'drizzle-orm/pg-core';
import { isCommercialTag } from './commercial-tags';
import type { SocialContext } from './context';
import type { PostService } from './posts';
import { affinityOf, exploration, jitter, NO_TASTE, spread, type Taste } from './recommendations';
import type { RecommendationService } from './recommendations';
import type { SafetyService } from './safety';
import { ads, adViews, posts, profiles } from './schema';
import { PUBLISHED, type PostRow, type Visibility } from './visibility';

const DAY_MS = 24 * 3600_000;
/** Un anuncio no se repite a la misma persona hasta pasado este tiempo. */
const REPEAT_AFTER_MS = DAY_MS;
const RETENTION_DAYS = 90;
/** Anuncios que se miran de una vez y, si pocos están a la venta, cuántas tandas más. */
const CANDIDATES = 200;
const BATCHES_MAX = 5;
/** Anuncios del mismo negocio en una tanda: que uno con muchos no tape a los demás. */
const PER_OWNER = 2;
/** Reels entre los que se elige al crear un anuncio. */
const REELS_SHOWN = 60;

/** Productos por identificador, desde el pilar que los vende: Social no lo conoce (regla 6). */
export type ProductLookup = (ids: string[]) => Promise<AdProduct[]>;

/** Un negocio que se anuncia: qué clase de producto vende y los que tiene hoy a la venta. */
export interface AdVenue {
  id: string;
  kind: AdProduct['kind'];
  products: AdProduct[];
  /** Los que ahora no se pueden comprar, y por qué. */
  offSale?: OffSale[];
  /** Lo vendido por cada anuncio, si el pilar lo sabe. */
  salesOf?: (adIds: string[]) => Promise<Map<string, AdSales>>;
}

export interface AdSales {
  sales: number;
  salesCents: number;
  commissionCents: number;
}
const NO_SALES: AdSales = { sales: 0, salesCents: 0, commissionCents: 0 };

type AdRow = typeof ads.$inferSelect;

/** Los productos de unos anuncios, por identificador; faltan los que no están a la venta. */
async function productsOf(rows: AdRow[], lookup: ProductLookup) {
  const found = await lookup([...new Set(rows.map((row) => row.productId))]);
  return new Map(found.map((product) => [product.id, product]));
}

interface Ranked {
  ad: AdRow;
  post: PostRow;
  authorId: string;
  fit: number;
  score: number;
}

/** Lo mejor de cada negocio, uno por reel; con menos sitio que anuncios, sin repetir negocio más de lo justo. */
function pick(ranked: Ranked[]): Ranked[] {
  const reels = new Set<string>();
  const owners = new Map<string, number>();
  return ranked.filter(({ post, authorId }) => {
    const already = owners.get(authorId) ?? 0;
    if (reels.has(post.id) || already >= PER_OWNER) return false;
    reels.add(post.id);
    owners.set(authorId, already + 1);
    return true;
  });
}

/**
 * De los gustos, solo lo que habla de comer o comprar: los temas de salud, religión, política o
 * vida sexual no pueden elegir publicidad (RGPD art. 9, DSA art. 26.3).
 */
const commercial = (taste: Taste): Taste => ({
  ...taste,
  tags: new Map([...taste.tags].filter(([tag]) => isCommercialTag(tag))),
});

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
    const day = Math.floor(this.ctx.clock.now().getTime() / DAY_MS);
    const { rows, onSale } = await this.sellable(viewerId, day, products);
    const [taste, tags] = personalized
      ? await Promise.all([
          this.recommendations.taste(viewerId).then(commercial),
          this.recommendations.tagsOf(rows.map((row) => row.post.id)),
        ])
      : [NO_TASTE, new Map<string, string[]>()];
    const ranked = rows
      .map(({ ad, post }): Ranked => {
        const { authorId } = post;
        const fit = affinityOf({ authorId, tags: tags.get(post.id) ?? [] }, taste);
        const score = fit * exploration(jitter(viewerId, ad.id, day));
        return { ad, post, authorId, fit, score };
      })
      .sort((a, b) => b.score - a.score);
    const chosen = spread(pick(ranked)).slice(0, REEL_ADS_MAX);
    const views = await this.hydrate(
      viewerId,
      chosen.map((row) => row.post),
    );
    return {
      every: REELS_PER_AD,
      ads: chosen.flatMap(({ ad, post: { id }, fit }) => {
        const post = views.get(id);
        const product = onSale.get(ad.productId)!;
        // Solo se dice «por tus gustos» cuando de verdad lo han movido.
        return post
          ? [{ id: ad.id, post, product, personalized: fit !== 1, consented: personalized }]
          : [];
      }),
    };
  }

  /** Candidatos con el producto a la venta: si en una tanda hay pocos, se mira la siguiente. */
  private async sellable(viewerId: string, day: number, products: ProductLookup) {
    const rows: { ad: AdRow; post: PostRow }[] = [];
    const onSale = new Map<string, AdProduct>();
    for (let batch = 0; batch < BATCHES_MAX; batch += 1) {
      const found = await this.candidates(viewerId, day, batch);
      const selling = await productsOf(
        found.map((row) => row.ad),
        products,
      );
      for (const [id, product] of selling) onSale.set(id, product);
      rows.push(...found.filter((row) => selling.has(row.ad.productId)));
      if (rows.length >= REEL_ADS_MAX * PER_OWNER || found.length < CANDIDATES) break;
    }
    return { rows, onSale };
  }

  /** Apunta lo que una persona hace con un anuncio; lo que haga su dueño no cuenta. */
  async record(viewerId: string, adId: string, event: AdEvent['event']): Promise<void> {
    const [ad] = await this.ctx.db.select().from(ads).where(eq(ads.id, adId));
    if (!ad) throw new LumenError('NOT_FOUND');
    if (ad.ownerId === viewerId) return;
    const now = this.ctx.clock.now();
    const again = new Date(now.getTime() - REPEAT_AFTER_MS);
    const hidden = event === 'oculto';
    const seen = event === 'visto';
    // Se abre lo que se está enseñando: si no, se cargaría su comisión a quien ya lo paró (R2A-19).
    const opened = event === 'abierto';
    if (opened && (!ad.active || ad.removedAt || !(await this.wasShown(viewerId, adId)))) return;
    // Una por persona y día: volver a pasar por él o abrirlo diez veces no infla las cifras.
    const once = (total: PgColumn, last: PgColumn) =>
      sql`${total} + case when ${last} > ${again.toISOString()}::timestamptz then 0 else 1 end`;
    await this.ctx.db
      .insert(adViews)
      .values({
        viewerId,
        adId,
        views: Number(seen),
        opens: Number(opened),
        hidden,
        seenAt: seen ? now : null,
        openedAt: opened ? now : null,
        lastAt: now,
      })
      .onConflictDoUpdate({
        target: [adViews.viewerId, adViews.adId],
        set: {
          ...(seen && { views: once(adViews.views, adViews.seenAt), seenAt: now }),
          ...(opened && { opens: once(adViews.opens, adViews.openedAt), openedAt: now }),
          ...(hidden && { hidden }),
          lastAt: now,
        },
      });
  }

  private async wasShown(viewerId: string, adId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ adId: adViews.adId })
      .from(adViews)
      .where(
        and(eq(adViews.viewerId, viewerId), eq(adViews.adId, adId), isNotNull(adViews.seenAt)),
      );
    return !!row;
  }

  /**
   * De qué anuncio viene cada producto que esta persona va a comprar: el último que abrió en los
   * días que cuentan, aunque después lo hayan parado o quitado. Lo decide el servidor, no el móvil.
   */
  async openedFor(viewerId: string, productIds: string[]): Promise<Map<string, string>> {
    if (!productIds.length) return new Map();
    const since = new Date(this.ctx.clock.now().getTime() - AD_ATTRIBUTION_DAYS * DAY_MS);
    const rows = await this.ctx.db
      .select({ id: ads.id, productId: ads.productId })
      .from(ads)
      .innerJoin(adViews, eq(adViews.adId, ads.id))
      .where(
        and(
          inArray(ads.productId, productIds),
          eq(adViews.viewerId, viewerId),
          gt(adViews.openedAt, since),
        ),
      )
      .orderBy(asc(adViews.openedAt));
    return new Map(rows.map((row) => [row.productId, row.id]));
  }

  /** Los anuncios de un negocio y con qué puede hacer otro. */
  async ofVenue(
    ownerId: string,
    { id: venueId, kind, products, offSale = [], salesOf }: AdVenue,
  ): Promise<VenueAds> {
    const since = new Date(this.ctx.clock.now().getTime() - AD_ATTRIBUTION_DAYS * DAY_MS);
    const mine = this.live(ownerId, venueId, since);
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
        .limit(REELS_SHOWN),
      this.ctx.db.select().from(profiles).where(eq(profiles.accountId, ownerId)),
    ]);
    const views = await this.hydrate(ownerId, [...rows.map((row) => row.post), ...reels]);
    const sold = await salesOf?.(rows.map((row) => row.ad.id));
    const byAd = new Map(totals.map((row) => [row.adId, row]));
    const onSale = new Map(products.map((product) => [product.id, product]));
    const off = new Map(offSale.map((one) => [one.product.id, one]));
    const shown = rows.flatMap(({ ad, post: row }): (VenueAd & { stopped: boolean })[] => {
      const post = views.get(row.id);
      if (!post) return [];
      const total = byAd.get(ad.id);
      const why = onSale.has(ad.productId) ? null : (off.get(ad.productId)?.why ?? 'sin-producto');
      return [
        {
          stopped: !!ad.removedAt,
          id: ad.id,
          post,
          product: onSale.get(ad.productId) ?? off.get(ad.productId)?.product ?? null,
          active: ad.active,
          state: stateOf(ad, row, why),
          views: ad.pastViews + Number(total?.views ?? 0),
          opens: ad.pastOpens + Number(total?.opens ?? 0),
          ...(sold?.get(ad.id) ?? NO_SALES),
        },
      ];
    });
    const which = (wanted: boolean) =>
      shown.flatMap(({ stopped, ...ad }) => (stopped === wanted ? [ad] : []));
    return {
      ads: which(false),
      stopped: which(true),
      reels: reels.flatMap((reel) => views.get(reel.id) ?? []),
      products,
      privateAccount: profile?.private ?? false,
    };
  }

  /**
   * Quien compone los pilares ya ha comprobado que el negocio es suyo. Volver a crear el mismo lo
   * enciende otra vez: no hay dos, y a quien lo ocultó no le vuelve a salir.
   */
  async create(
    ownerId: string,
    { id: venueId, kind, products }: AdVenue,
    { postId, productId }: AdCreate,
  ): Promise<void> {
    if (!products.some((product) => product.id === productId)) throw new LumenError('NOT_FOUND');
    await this.ctx.db.transaction(async (tx) => {
      // El reel, bloqueado, pone en fila las altas a la vez del mismo anuncio.
      const [post] = await tx
        .select({ id: posts.id })
        .from(posts)
        .where(and(eq(posts.id, postId), this.promotable(ownerId, venueId, kind)))
        .for('update');
      if (!post) throw new LumenError('NOT_FOUND');
      const live = await tx.select().from(ads).where(this.live(ownerId, venueId));
      if (live.some((ad) => ad.postId === postId && ad.productId === productId)) return;
      if (live.length >= VENUE_ADS_MAX) throw new LumenError('CONFLICT');
      const createdAt = this.ctx.clock.now();
      await tx
        .insert(ads)
        .values({ id: uuidv7(), postId, ownerId, venueId, productId, createdAt })
        .onConflictDoUpdate({
          target: [ads.postId, ads.productId],
          set: { removedAt: null, active: true, createdAt },
        });
    });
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
    await this.ctx.db
      .update(ads)
      .set({ removedAt: this.ctx.clock.now() })
      .where(this.own(ownerId, adId));
  }

  async purge(accountId: string): Promise<void> {
    await this.fold(eq(adViews.viewerId, accountId));
    await this.ctx.db.delete(ads).where(eq(ads.ownerId, accountId));
  }

  async purgeExpired(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - RETENTION_DAYS * DAY_MS);
    // Pedir no ver más un anuncio es una decisión de la persona, no un registro: no caduca.
    // De esos solo queda que lo ocultó, sin cuándo lo vio.
    const told = or(
      eq(adViews.hidden, false),
      isNotNull(adViews.seenAt),
      isNotNull(adViews.openedAt),
    );
    await this.fold(and(lt(adViews.lastAt, before), told)!, true);
    await this.ctx.db.delete(ads).where(lt(ads.removedAt, before));
  }

  /** Borra lo que hizo cada persona. Quien se anuncia conserva sus totales, sin saber de quién eran. */
  private async fold(which: SQL, keepHidden = false): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const gone = await tx.delete(adViews).where(which).returning();
      const kept = gone.filter((row) => keepHidden && row.hidden);
      if (kept.length) {
        const blank = { views: 0, opens: 0, seenAt: null, openedAt: null };
        await tx.insert(adViews).values(kept.map((row) => ({ ...row, ...blank })));
      }
      const totals = new Map<string, { views: number; opens: number }>();
      for (const { adId, views, opens } of gone) {
        const sums = totals.get(adId) ?? { views: 0, opens: 0 };
        totals.set(adId, { views: sums.views + views, opens: sums.opens + opens });
      }
      for (const [adId, { views, opens }] of totals) {
        if (!views && !opens) continue;
        await tx
          .update(ads)
          .set({
            pastViews: sql`${ads.pastViews} + ${views}`,
            pastOpens: sql`${ads.pastOpens} + ${opens}`,
          })
          .where(eq(ads.id, adId));
      }
    });
  }

  private own(ownerId: string, adId: string) {
    return and(eq(ads.id, adId), eq(ads.ownerId, ownerId), isNull(ads.removedAt));
  }

  /** Los que un negocio tiene puestos, sin los de reels borrados; con `since`, los quitados desde entonces. */
  private live(ownerId: string, venueId: string, since?: Date) {
    return and(
      eq(ads.ownerId, ownerId),
      eq(ads.venueId, venueId),
      or(isNull(ads.removedAt), since && gt(ads.removedAt, since)),
      isNotNull(ads.postId),
    );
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
      PUBLISHED,
      kind === 'plato' ? sql`${posts.lumenTag} @> ${tag}::jsonb` : undefined,
    );
  }

  /**
   * Los que podría ver esta persona, en un orden al azar que cambia cada día: todos tienen la misma
   * oportunidad, no solo los más nuevos.
   */
  private async candidates(
    viewerId: string,
    day: number,
    batch: number,
  ): Promise<{ ad: AdRow; post: PostRow }[]> {
    const repeatAfter = new Date(this.ctx.clock.now().getTime() - REPEAT_AFTER_MS);
    const other = alias(ads, 'other');
    // Descansa el anuncio visto hoy; el reel oculto no vuelve, tampoco con otro producto.
    const resting = this.ctx.db
      .select({ one: sql`1` })
      .from(adViews)
      .innerJoin(other, eq(other.id, adViews.adId))
      .where(
        and(
          eq(adViews.viewerId, viewerId),
          or(
            and(eq(adViews.adId, ads.id), gt(adViews.lastAt, repeatAfter)),
            and(eq(adViews.hidden, true), eq(other.postId, ads.postId)),
          ),
        ),
      );
    return this.ctx.db
      .select({ ad: ads, post: posts })
      .from(ads)
      .innerJoin(posts, eq(posts.id, ads.postId))
      .where(
        and(
          eq(ads.active, true),
          isNull(ads.removedAt),
          ne(ads.ownerId, viewerId),
          sql`not exists ${resting}`,
          await this.visibility.postFilter(viewerId),
          await this.safety.sensitiveFilter(viewerId),
        ),
      )
      .orderBy(sql`md5(${ads.id}::text || ${`${viewerId}:${day}`})`, asc(ads.id))
      .limit(CANDIDATES)
      .offset(batch * CANDIDATES);
  }

  private async hydrate(viewerId: string, rows: PostRow[]) {
    const unique = [...new Map(rows.map((row) => [row.id, row])).values()];
    const views = await this.posts.hydrate(viewerId, unique);
    return new Map(views.map((post) => [post.id, post]));
  }
}

/** Si sale a otras personas o por qué no. */
function stateOf(ad: AdRow, post: PostRow, why: OffSale['why'] | null): VenueAdState {
  if (!ad.active) return 'pausado';
  if (post.archived || post.removedAt) return 'sin-reel';
  return why ?? 'activo';
}
