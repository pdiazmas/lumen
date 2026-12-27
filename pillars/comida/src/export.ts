import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { eq, getTableName } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { ComidaContext } from './context';
import * as s from './schema';

/** Tablas con datos de la cuenta que no salen en ninguna lista de Comida, y de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  reviews: [s.reviews, s.reviews.authorId],
  recommendations: [s.recommendations, s.recommendations.ownerId],
  waitlist: [s.waitlist, s.waitlist.ownerId],
  groupOrders: [s.groupOrders, s.groupOrders.hostId],
  ownRestaurants: [s.restaurants, s.restaurants.ownerId],
  settlements: [s.settlements, s.settlements.payeeId],
};

export const COMIDA_COPY: CopyCoverage = {
  included: [
    ...Object.values(OWN).map(([table]) => getTableName(table)),
    ...['addresses', 'orders', 'order_items', 'issues', 'favorites', 'reservations', 'dishes'],
    ...['food_lists', 'food_list_items'],
  ],
  omitted: {
    order_intents: 'intentos de cobro sin pedido: claves internas para no cobrar dos veces',
  },
};

/** Lo que las listas de la app no enseñan: textos de incidencias, carta propia y lo demás. */
export async function exportComidaRows({ db }: ComidaContext, accountId: string) {
  const [issues, menu, listed, rows] = await Promise.all([
    db
      .select({ issue: s.issues })
      .from(s.issues)
      .innerJoin(s.orders, eq(s.orders.id, s.issues.orderId))
      .where(eq(s.orders.ownerId, accountId)),
    db
      .select({ dish: s.dishes })
      .from(s.dishes)
      .innerJoin(s.restaurants, eq(s.restaurants.id, s.dishes.restaurantId))
      .where(eq(s.restaurants.ownerId, accountId)),
    db
      .select({ listId: s.foodListItems.listId, name: s.restaurants.name })
      .from(s.foodListItems)
      .innerJoin(s.foodLists, eq(s.foodLists.id, s.foodListItems.listId))
      .innerJoin(s.restaurants, eq(s.restaurants.id, s.foodListItems.restaurantId))
      .where(eq(s.foodLists.ownerId, accountId)),
    collectExport(OWN, ([table, owner]) => db.select().from(table).where(eq(owner, accountId))),
  ]);
  return {
    listed,
    ...rows,
    issues: issues.map(({ issue }) => issue),
    ownMenu: menu.map(({ dish }) => dish),
  };
}
