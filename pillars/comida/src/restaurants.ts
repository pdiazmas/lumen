import {
  CUISINES,
  DIETS,
  LumenError,
  RESTAURANTS_SHOWN,
  type AdProduct,
  type Diet,
  type Dish,
  type OffSale,
  type Restaurant,
  type RestaurantCard,
  type RestaurantQuery,
  type SellerIdentity,
} from '@lumen/contracts';
import { everyWord, plainContains } from '@lumen/search';
import {
  and,
  arrayContains,
  arrayOverlaps,
  asc,
  desc,
  eq,
  exists,
  inArray,
  or,
  type SQL,
} from 'drizzle-orm';
import type { ComidaContext } from './context';
import { clockText, localNow, type LocalNow } from './localtime';
import type { ReviewService } from './reviews';
import { LISTED, OFFERS, dishes, favorites, recommendations, restaurants } from './schema';

export type RestaurantRow = typeof restaurants.$inferSelect;
export type DishRow = typeof dishes.$inferSelect;

/** Un plato como lo enseña un anuncio. */
const advertised = (dish: DishRow, venue: RestaurantRow): AdProduct => ({
  kind: 'plato',
  id: dish.id,
  name: dish.name,
  priceCents: dish.priceCents,
  venueId: venue.id,
  venueName: venue.name,
});

/**
 * `true` si está dentro del horario; abrir y cerrar a la misma hora es no cerrar nunca. La hora llega
 * ya calculada: con miles de locales, sacarla para cada uno era la mitad de lo que tarda la lista.
 */
export function isOpen(
  row: Pick<RestaurantRow, 'opensAt' | 'closesAt'>,
  { minutes }: Pick<LocalNow, 'minutes'>,
): boolean {
  if (row.opensAt === row.closesAt) return true;
  return row.opensAt < row.closesAt
    ? minutes >= row.opensAt && minutes < row.closesAt
    : minutes >= row.opensAt || minutes < row.closesAt;
}

/** Acepta pedidos ahora: dentro de su horario y sin la pausa puesta. */
export const takesOrders = (
  row: Pick<RestaurantRow, 'opensAt' | 'closesAt' | 'paused'>,
  now: Pick<LocalNow, 'minutes'>,
): boolean => !row.paused && isOpen(row, now);

const bare = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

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

  /**
   * Sin los restaurantes de una cuenta con una medida o congelada: nadie atendería el pedido. Los de
   * prueba no son de nadie, y cada dueño sigue viendo los suyos.
   */
  private async attended<T extends { ownerId: string | null }>(rows: T[], viewerId?: string) {
    const owners = rows.flatMap(({ ownerId }) => (ownerId && ownerId !== viewerId ? ownerId : []));
    const active = await this.ctx.activeAmong([...new Set(owners)]);
    return rows.filter(({ ownerId }) => !ownerId || ownerId === viewerId || active.has(ownerId));
  }

  /** Tarjetas con lo que depende de quien mira: su valoración media y si lo tiene guardado. */
  async cards(found: RestaurantRow[], viewerId: string): Promise<RestaurantCard[]> {
    const rows = await this.attended(found, viewerId);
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
    const now = localNow(this.ctx.clock.now());
    const names = rows.map((row) => bare(row.name));
    const isRepeated = (name: string) =>
      names.indexOf(bare(name)) !== names.lastIndexOf(bare(name));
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
      ...(row.paused ? {} : { opensAt: clockText(row.opensAt) }),
      rating: ratings.get(row.id) ?? null,
      favorite: mine.has(row.id),
      reservable: row.seats > 0,
      bookingDiscountPercent: row.seats > 0 ? row.bookingDiscount : 0,
      recommended: praised.has(row.id),
      ...(isRepeated(row.name) ? { where: row.address } : {}),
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
    const q = query.q?.trim();
    // «vegan» también encuentra los locales con platos de la dieta «vegano», y «japonés», los de
    // cocina «japonesa».
    const starting = <T extends string>(options: readonly T[], word: string) => {
      const wanted = bare(word);
      return wanted.length >= 3 ? options.filter((option) => option.startsWith(wanted)) : [];
    };
    const onDiet = (diets: Diet[]) =>
      diets.length ? dishOf(arrayOverlaps(dishes.diets, diets)) : undefined;
    // Cada palabra, donde sea: «forno margarita» es el local y uno de sus platos.
    const mentions = (word: string) => {
      const cuisines = starting(CUISINES, word);
      return or(
        plainContains(restaurants.plain, word),
        dishOf(plainContains(dishes.plain, word)),
        onDiet(starting(DIETS, word)),
        cuisines.length ? inArray(restaurants.cuisine, cuisines) : undefined,
      );
    };
    const rows = await this.ctx.db
      .select()
      .from(restaurants)
      .where(
        and(
          LISTED,
          OFFERS,
          query.cuisine ? eq(restaurants.cuisine, query.cuisine) : undefined,
          query.mode === 'domicilio' ? restaurants.delivery : undefined,
          query.mode === 'recoger' ? restaurants.pickup : undefined,
          query.diet ? dishOf(arrayContains(dishes.diets, [query.diet])) : undefined,
          // «Sin gluten» es una dieta de dos palabras, no «sin» y «gluten» por separado.
          q
            ? or(everyWord(q, mentions), onDiet(starting(DIETS, q.replace(/\s+/g, '-'))))
            : undefined,
        ),
      )
      .orderBy(asc(restaurants.position));
    const now = localNow(this.ctx.clock.now());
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
      .where(and(eq(favorites.ownerId, viewerId), LISTED))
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
    if (on) {
      await this.venue(id, viewerId);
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

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(favorites).where(eq(favorites.ownerId, ownerId));
    await this.ctx.db.delete(recommendations).where(eq(recommendations.ownerId, ownerId));
  }

  async row(id: string): Promise<RestaurantRow> {
    const [row] = await this.ctx.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, id), LISTED));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Un restaurante donde se puede pedir o reservar ahora; `row` vale también para lo ya hecho. */
  async venue(id: string, viewerId?: string): Promise<RestaurantRow> {
    const [row] = await this.attended([await this.row(id)], viewerId);
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Quién vende, para saberlo antes de pagar (NUC-06). */
  async seller(id: string, viewerId: string): Promise<SellerIdentity> {
    const { business } = await this.venue(id, viewerId);
    return { business };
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
      .select({ dish: dishes, venue: restaurants, ownerId: restaurants.ownerId })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(and(which, dishes.available, LISTED))
      .orderBy(asc(dishes.position));
    const now = localNow(this.ctx.clock.now());
    return (await this.attended(rows))
      .filter(({ venue }) => !onlyOpen || takesOrders(venue, now))
      .map(({ dish, venue }) => advertised(dish, venue));
  }

  /** Lo suyo que ahora no se puede pedir, y por qué: el plato está agotado o el local, en pausa. */
  async unsold(restaurantId: string): Promise<OffSale[]> {
    const rows = await this.ctx.db
      .select({ dish: dishes, venue: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(
        and(
          eq(dishes.restaurantId, restaurantId),
          LISTED,
          or(eq(dishes.available, false), restaurants.paused),
        ),
      );
    return rows.map(({ dish, venue }) => ({
      product: advertised(dish, venue),
      why: dish.available ? 'vacaciones' : 'agotado',
    }));
  }

  /** Ficha con la carta agrupada por secciones, en el orden que puso el restaurante. */
  async get(id: string, viewerId: string): Promise<Restaurant> {
    const row = await this.venue(id, viewerId);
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
      ...(row.ownerId === viewerId ? { mine: true as const } : {}),
    };
  }
}
