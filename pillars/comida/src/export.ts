import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { inArray, and, eq, getTableName, isNotNull, ne } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { ComidaContext } from './context';
import { clockText } from './localtime';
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

/** Las que solo guardan de qué local son: en la copia va su nombre, aunque ya haya cerrado. */
const BY_VENUE = ['reviews', 'recommendations', 'waitlist', 'groupOrders'] as const;
type Rows = Record<string, Record<string, unknown>[]>;

async function venueNames({ db }: ComidaContext, rows: Rows): Promise<Map<unknown, string>> {
  const ids = BY_VENUE.flatMap((key) => rows[key]!.map((row) => String(row.restaurantId)));
  const found = await db
    .select({ id: s.restaurants.id, name: s.restaurants.name })
    .from(s.restaurants)
    .where(inArray(s.restaurants.id, ids));
  return new Map(found.map(({ id, name }) => [id, name]));
}

/** Con el nombre del local y la hora escrita, y sin las marcas internas (R5A-10). */
function readable(
  { restaurantId, minutes, authorOut: _, ...row }: Record<string, unknown>,
  names: Map<unknown, string>,
) {
  const time = typeof minutes === 'number' ? { time: clockText(minutes) } : {};
  return { restaurant: names.get(restaurantId), ...row, ...time };
}

/** Lo que las listas de la app no enseñan: textos de incidencias, carta propia y lo demás. */
export async function exportComidaRows(ctx: ComidaContext, accountId: string) {
  const { db } = ctx;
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
  const names = await venueNames(ctx, rows);
  return {
    listed,
    ...rows,
    ...Object.fromEntries(
      BY_VENUE.map((key) => [key, rows[key]!.map((row) => readable(row, names))]),
    ),
    favorites: liked.map(({ name }) => name),
    issues: issues.map(({ issue: { venueAnswer: _, ...issue } }) => issue),
    claimAnswers: answers,
    reviewReplies: replies,
    ownMenu: menu.map(({ dish }) => dish),
  };
}
