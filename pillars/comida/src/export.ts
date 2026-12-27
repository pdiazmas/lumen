import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { and, eq, getTableName, isNotNull, ne } from 'drizzle-orm';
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
  const [issues, answers, replies, menu, listed, liked, rows] = await Promise.all([
    db
      .select({ issue: s.issues })
      .from(s.issues)
      .innerJoin(s.orders, eq(s.orders.id, s.issues.orderId))
      .where(eq(s.orders.ownerId, accountId)),
    // Lo que explicó como restaurante, que es suyo; a quien reclamó no se le enseña (R3B-01).
    db
      .select({ orderId: s.issues.orderId, answer: s.issues.venueAnswer })
      .from(s.issues)
      .innerJoin(s.orders, eq(s.orders.id, s.issues.orderId))
      .innerJoin(s.restaurants, eq(s.restaurants.id, s.orders.restaurantId))
      .where(and(eq(s.restaurants.ownerId, accountId), ne(s.issues.venueAnswer, ''))),
    // Lo que contestó en las reseñas de sus locales, sin el texto de quien las escribió (R4B-03).
    db
      .select({ restaurant: s.restaurants.name, reply: s.reviews.reply })
      .from(s.reviews)
      .innerJoin(s.restaurants, eq(s.restaurants.id, s.reviews.restaurantId))
      .where(and(eq(s.restaurants.ownerId, accountId), isNotNull(s.reviews.reply))),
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
    db
      .select({ name: s.restaurants.name })
      .from(s.favorites)
      .innerJoin(s.restaurants, eq(s.restaurants.id, s.favorites.restaurantId))
      .where(eq(s.favorites.ownerId, accountId)),
    collectExport(OWN, ([table, owner]) => db.select().from(table).where(eq(owner, accountId))),
  ]);
  return {
    listed,
    ...rows,
    favorites: liked.map(({ name }) => name),
    issues: issues.map(({ issue: { venueAnswer: _, ...issue } }) => issue),
    claimAnswers: answers,
    reviewReplies: replies,
    ownMenu: menu.map(({ dish }) => dish),
  };
}
