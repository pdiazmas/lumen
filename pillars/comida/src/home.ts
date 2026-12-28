import { HOME_MODULE_MAX, type RestaurantCard } from '@lumen/contracts';
import { and, desc, eq, gt, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import type { ComidaContext } from './context';
import type { RestaurantRow, RestaurantService } from './restaurants';
import { LISTED, OFFERS, orders, recommendations, restaurants } from './schema';

export interface FriendPick {
  restaurant: RestaurantCard;
  /** Quién lo recomienda, de entre las cuentas por las que se preguntó. */
  by: string[];
}

/**
 * Portada personal de Comida (COM-01, COM-08, COM-19). Sale solo de lo que la persona ha pedido y
 * de lo que otras han recomendado a propósito: ni los favoritos ni las reseñas de nadie se enseñan.
 */
export class HomeService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly restaurantService: RestaurantService,
  ) {}

  private active(...conditions: Parameters<typeof and>): Promise<RestaurantRow[]> {
    return this.ctx.db
      .select()
      .from(restaurants)
      .where(and(LISTED, OFFERS, ...conditions))
      .orderBy(desc(restaurants.bookingDiscount), restaurants.position)
      .limit(HOME_MODULE_MAX);
  }

  /** Dónde ha pedido la persona, lo más repetido primero; los pedidos cancelados no cuentan. */
  private async habits(viewerId: string): Promise<RestaurantRow[]> {
    const rows = await this.ctx.db
      .select({ restaurant: restaurants, times: sql<number>`count(*)::int` })
      .from(orders)
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(and(eq(orders.ownerId, viewerId), isNull(orders.cancelledAt), LISTED))
      .groupBy(restaurants.id)
      .orderBy(desc(sql`count(*)`), desc(sql`max(${orders.id}::text)`));
    return rows.map((row) => row.restaurant);
  }

  async modules(viewerId: string) {
    const ordered = await this.habits(viewerId);
    // «Repetir» es su propio historial; recomendar a partir de él pide permiso (NUC-10).
    const favourite = (await this.ctx.mayUseOrders(viewerId)) ? ordered[0]?.cuisine : undefined;
    const [forYou, deals] = await Promise.all([
      // Quien aún no ha pedido, o no ha dado permiso, ve los sitios destacados, para que la portada no salga vacía.
      favourite
        ? this.active(
            eq(restaurants.cuisine, favourite),
            notInArray(
              restaurants.id,
              ordered.map((row) => row.id),
            ),
          )
        : this.active(),
      this.active(gt(restaurants.bookingDiscount, 0), gt(restaurants.seats, 0)),
    ]);
    const cards = (rows: RestaurantRow[]) => this.restaurantService.cards(rows, viewerId);
    const [again, forYouCards, dealCards] = await Promise.all([
      cards(ordered.slice(0, HOME_MODULE_MAX)),
      cards(forYou),
      cards(deals),
    ]);
    return { again, forYou: forYouCards, personal: !!favourite, deals: dealCards };
  }

  /** Restaurantes recomendados por alguna de esas cuentas, el más recomendado primero. */
  async recommendedBy(
    viewerId: string,
    accountIds: string[],
    max = HOME_MODULE_MAX,
  ): Promise<FriendPick[]> {
    if (!accountIds.length) return [];
    const rows = await this.ctx.db
      .select({ restaurant: restaurants, by: recommendations.ownerId })
      .from(recommendations)
      .innerJoin(restaurants, eq(restaurants.id, recommendations.restaurantId))
      .where(and(inArray(recommendations.ownerId, accountIds), LISTED))
      .orderBy(desc(recommendations.createdAt));
    const picks = new Map<string, { row: RestaurantRow; by: string[] }>();
    for (const { restaurant, by } of rows) {
      const pick = picks.get(restaurant.id) ?? { row: restaurant, by: [] };
      pick.by.push(by);
      picks.set(restaurant.id, pick);
    }
    // Las filas llegan de la más reciente a la más antigua: la última recomendación siempre sale,
    // aunque otros locales tengan más votos, y el resto se ordena por cuánta gente lo recomienda.
    const [latest, ...older] = [...picks.values()];
    const top = [...older, ...(latest ? [latest] : [])]
      .sort((a, b) => Number(b === latest) - Number(a === latest) || b.by.length - a.by.length)
      .slice(0, max)
      .sort((a, b) => b.by.length - a.by.length);
    const cards = await this.restaurantService.cards(
      top.map((pick) => pick.row),
      viewerId,
    );
    const cardOf = new Map(cards.map((card) => [card.id, card]));
    return top.flatMap(({ row, by }) => {
      const restaurant = cardOf.get(row.id);
      return restaurant ? [{ restaurant, by }] : [];
    });
  }
}
