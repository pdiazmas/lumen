import {
  CUISINES,
  DIETS,
  LumenError,
  RESTAURANTS_SHOWN,
  type AdProduct,
  type Dish,
  type Restaurant,
  type RestaurantCard,
  type RestaurantQuery,
} from '@lumen/contracts';
import {
  and,
  arrayContains,
  arrayOverlaps,
  asc,
  desc,
  eq,
  exists,
  inArray,
  like,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { ComidaContext } from './context';
import { clockText, localNow } from './localtime';
import type { ReviewService } from './reviews';
import { dishes, favorites, recommendations, restaurants } from './schema';

export type RestaurantRow = typeof restaurants.$inferSelect;
export type DishRow = typeof dishes.$inferSelect;

/** `true` si está dentro del horario; abrir y cerrar a la misma hora es no cerrar nunca. */
export function isOpen(row: Pick<RestaurantRow, 'opensAt' | 'closesAt'>, now: Date): boolean {
  if (row.opensAt === row.closesAt) return true;
  const { minutes } = localNow(now);
  return row.opensAt < row.closesAt
    ? minutes >= row.opensAt && minutes < row.closesAt
    : minutes >= row.opensAt || minutes < row.closesAt;
}

/** Acepta pedidos ahora: dentro de su horario y sin la pausa puesta. */
export const takesOrders = (
  row: Pick<RestaurantRow, 'opensAt' | 'closesAt' | 'paused'>,
  now: Date,
): boolean => !row.paused && isOpen(row, now);

/** Sin mayúsculas ni acentos, para que «cafe» encuentre «Café». */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}|·/gu, '')
    .toLowerCase();

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

const dishView = (row: DishRow): Dish => ({
  id: row.id,
  name: row.name,
  description: row.description,
  priceCents: row.priceCents,
  allergens: row.allergens,
  traces: row.traces,
  diets: row.diets,
});

/** Restaurantes y su carta (COM-02, COM-04, COM-23). */
export class RestaurantService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly reviews: ReviewService,
  ) {}

  /** Tarjetas con lo que depende de quien mira: su valoración media y si lo tiene guardado. */
  async cards(rows: RestaurantRow[], viewerId: string): Promise<RestaurantCard[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const marked = async (table: typeof favorites | typeof recommendations) => {
      const found = await this.ctx.db
        .select({ id: table.restaurantId })
        .from(table)
        .where(and(eq(table.ownerId, viewerId), inArray(table.restaurantId, ids)));
      return new Set(found.map((row) => row.id));
    };
    const [ratings, mine, praised] = await Promise.all([
      this.reviews.summaries(ids),
      marked(favorites),
      marked(recommendations),
    ]);
    const now = this.ctx.clock.now();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      cuisine: row.cuisine,
      priceLevel: row.priceLevel,
      prepMinutes: row.prepMinutes,
      deliveryFeeCents: row.deliveryFeeCents,
      delivery: row.delivery,
      pickup: row.pickup,
      open: takesOrders(row, now),
      closesAt: clockText(row.closesAt),
      rating: ratings.get(row.id) ?? null,
      favorite: mine.has(row.id),
      reservable: row.seats > 0,
      bookingDiscountPercent: row.seats > 0 ? row.bookingDiscount : 0,
      recommended: praised.has(row.id),
    }));
  }

  /**
   * Los abiertos primero. Cada palabra buscada tiene que estar en el restaurante, su cocina o sus
   * platos: «pizza» encuentra la sección Pizzas.
   */
  async list(query: RestaurantQuery, viewerId: string): Promise<RestaurantCard[]> {
    const dishOf = (condition: SQL | undefined) =>
      exists(
        this.ctx.db
          .select({ id: dishes.id })
          .from(dishes)
          .where(and(eq(dishes.restaurantId, restaurants.id), dishes.available, condition)),
      );
    const wanted = plain(query.q ?? '').trim();
    const mentions = (word: string) => {
      const pattern = `%${escapeLike(word)}%`;
      const cuisines = CUISINES.filter((cuisine) => cuisine.includes(word));
      return or(
        like(restaurants.plain, pattern),
        cuisines.length ? inArray(restaurants.cuisine, cuisines) : undefined,
        dishOf(like(dishes.plain, pattern)),
      );
    };
    // «vegan» y «sin gluten» también encuentran los locales con platos de esa dieta.
    const diet = wanted.replace(/\s+/g, '-');
    const diets = diet.length >= 3 ? DIETS.filter((item) => item.startsWith(diet)) : [];
    const rows = await this.ctx.db
      .select()
      .from(restaurants)
      .where(
        and(
          restaurants.active,
          query.cuisine ? eq(restaurants.cuisine, query.cuisine) : undefined,
          query.mode === 'domicilio' ? restaurants.delivery : undefined,
          query.mode === 'recoger' ? restaurants.pickup : undefined,
          query.diet ? dishOf(arrayContains(dishes.diets, [query.diet])) : undefined,
          wanted
            ? or(
                and(...wanted.split(/\s+/).map(mentions)),
                diets.length ? dishOf(arrayOverlaps(dishes.diets, diets)) : undefined,
              )
            : undefined,
        ),
      )
      .orderBy(asc(restaurants.position));
    const now = this.ctx.clock.now();
    const ranked = await this.ranked(rows, query.sort);
    const shown = [
      ...ranked.filter((row) => takesOrders(row, now)),
      ...ranked.filter((row) => !takesOrders(row, now)),
    ].slice(0, RESTAURANTS_SHOWN);
    return this.cards(shown, viewerId);
  }

  /** Se ordena todo lo encontrado antes de cortar: el primero es de verdad el mejor o el más barato. */
  private async ranked(rows: RestaurantRow[], sort: RestaurantQuery['sort']) {
    if (sort === 'precio') return rows.sort((a, b) => a.priceLevel - b.priceLevel);
    if (sort === 'rapidez') return rows.sort((a, b) => a.prepMinutes - b.prepMinutes);
    if (sort !== 'valoracion') return rows;
    const ratings = await this.reviews.summaries(rows.map((row) => row.id));
    // Sin reseñas, al final; con la misma media, primero el que tiene más.
    const score = ({ id }: RestaurantRow) => ratings.get(id) ?? { average: 0, count: 0 };
    return rows.sort(
      (a, b) => score(b).average - score(a).average || score(b).count - score(a).count,
    );
  }

  /** Mis restaurantes guardados, el último primero (COM-07). */
  async favorites(viewerId: string): Promise<RestaurantCard[]> {
    const rows = await this.ctx.db
      .select({ restaurant: restaurants })
      .from(favorites)
      .innerJoin(restaurants, eq(restaurants.id, favorites.restaurantId))
      .where(and(eq(favorites.ownerId, viewerId), restaurants.active))
      .orderBy(desc(favorites.createdAt))
      .limit(RESTAURANTS_SHOWN);
    return this.cards(
      rows.map((row) => row.restaurant),
      viewerId,
    );
  }

  /** Pone o quita la marca de una persona sobre un restaurante: guardado o recomendado. */
  private async mark(
    table: typeof favorites | typeof recommendations,
    viewerId: string,
    id: string,
    on: boolean,
  ): Promise<void> {
    await this.row(id);
    if (on) {
      const createdAt = this.ctx.clock.now();
      await this.ctx.db
        .insert(table)
        .values({ ownerId: viewerId, restaurantId: id, createdAt })
        // Volver a marcar lo pone al día: lo recién recomendado sube en «Lo recomiendan tus amigos».
        .onConflictDoUpdate({ target: [table.ownerId, table.restaurantId], set: { createdAt } });
    } else {
      await this.ctx.db
        .delete(table)
        .where(and(eq(table.ownerId, viewerId), eq(table.restaurantId, id)));
    }
  }

  setFavorite(viewerId: string, id: string, favorite: boolean): Promise<void> {
    return this.mark(favorites, viewerId, id, favorite);
  }

  /** Recomendarlo lo enseña, con el nombre de quien recomienda, a quienes le siguen (COM-08). */
  setRecommended(viewerId: string, id: string, recommended: boolean): Promise<void> {
    return this.mark(recommendations, viewerId, id, recommended);
  }

  /** Los nombres de los que recomienda una cuenta, para su copia de datos. */
  async recommendedNames(ownerId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ name: restaurants.name })
      .from(recommendations)
      .innerJoin(restaurants, eq(restaurants.id, recommendations.restaurantId))
      .where(eq(recommendations.ownerId, ownerId))
      .orderBy(desc(recommendations.createdAt));
    return rows.map((row) => row.name);
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(favorites).where(eq(favorites.ownerId, ownerId));
    await this.ctx.db.delete(recommendations).where(eq(recommendations.ownerId, ownerId));
  }

  async row(id: string): Promise<RestaurantRow> {
    const [row] = await this.ctx.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, id), restaurants.active));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Platos disponibles de un restaurante, por su identificador. */
  async dishRows(restaurantId: string, ids: string[]): Promise<DishRow[]> {
    return this.ctx.db
      .select()
      .from(dishes)
      .where(and(eq(dishes.restaurantId, restaurantId), dishes.available, inArray(dishes.id, ids)));
  }

  /**
   * Platos a la venta, como producto de un anuncio (EMP-06). Con `open`, solo los de restaurantes
   * abiertos ahora: no se anuncia lo que no se puede pedir.
   */
  async products(ids: string[], { open }: { open: boolean }): Promise<AdProduct[]> {
    if (!ids.length) return [];
    return this.sellable(inArray(dishes.id, ids), open);
  }

  /** Todo lo que un restaurante tiene a la venta, para elegir qué anunciar. */
  productsOf(restaurantId: string): Promise<AdProduct[]> {
    return this.sellable(eq(dishes.restaurantId, restaurantId), false);
  }

  private async sellable(which: SQL, onlyOpen: boolean): Promise<AdProduct[]> {
    const rows = await this.ctx.db
      .select({ dish: dishes, venue: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(and(which, dishes.available, restaurants.active))
      .orderBy(asc(dishes.position));
    const now = this.ctx.clock.now();
    return rows
      .filter(({ venue }) => !onlyOpen || takesOrders(venue, now))
      .map(({ dish, venue }) => ({
        kind: 'plato' as const,
        id: dish.id,
        name: dish.name,
        priceCents: dish.priceCents,
        venueId: venue.id,
        venueName: venue.name,
      }));
  }

  /** Ficha con la carta agrupada por secciones, en el orden que puso el restaurante. */
  async get(id: string, viewerId: string): Promise<Restaurant> {
    const row = await this.row(id);
    const menu = await this.ctx.db
      .select()
      .from(dishes)
      .where(and(eq(dishes.restaurantId, id), dishes.available))
      .orderBy(asc(dishes.position));
    const sections = new Map<string, Dish[]>();
    for (const dish of menu) {
      sections.set(dish.section, [...(sections.get(dish.section) ?? []), dishView(dish)]);
    }
    return {
      ...(await this.cards([row], viewerId))[0]!,
      description: row.description,
      address: row.address,
      sections: [...sections].map(([name, list]) => ({ name, dishes: list })),
    };
  }
}
