import { LumenError } from '@lumen/contracts';
import { AddressService } from './addresses';
import type { ComidaContext } from './context';
import { GroupOrderService } from './groups';
import { HomeService } from './home';
import { OrderService } from './orders';
import { OwnerService } from './owners';
import { SettlementService } from './settlements';
import { ReservationService } from './reservations';
import { RestaurantService } from './restaurants';
import { ReviewService } from './reviews';
import { demoVenueId, seedDemo } from './seed';

import { FoodListService } from './lists';
import { WaitlistService } from './waitlist';
import { comidaCenterSource } from './center';

export * from './context';
export * as comidaSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `comida`. */
export const COMIDA_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pedidos y reservas que caben en la copia de datos: más de los que nadie llega a hacer. */
const EXPORT_MAX = 10_000;

/** Pilar Comida (COM): restaurantes, carta, direcciones y pedidos pagados con la Cartera. */
export function createComida(ctx: ComidaContext) {
  const reviews = new ReviewService(ctx);
  const restaurants = new RestaurantService(ctx, reviews);
  const home = new HomeService(ctx, restaurants);
  const reservations = new ReservationService(ctx, restaurants);
  const waiting = new WaitlistService(ctx, reservations, restaurants);
  const lists = new FoodListService(ctx, restaurants);
  const groups = new GroupOrderService(ctx, restaurants);
  const orders = new OrderService(ctx, restaurants, groups);
  const addresses = new AddressService(ctx);
  const owners = new OwnerService(ctx, reviews, orders, reservations);
  const settlements = new SettlementService(ctx, owners);
  return {
    ctx,
    restaurants,
    home,
    groups,
    orders,
    addresses,
    reviews,
    reservations,
    waitlist: waiting,
    /** Avisos para el centro del Núcleo. */
    center: comidaCenterSource(ctx, { waitlist: waiting, reservations, orders, owners }),
    lists,
    owners,
    settlements,
    /** Restaurantes inventados para desarrollo y pruebas; no se llama en producción. */
    seedDemo: () => seedDemo(ctx),
    demoVenueId: (name: string) => demoVenueId(ctx, name),
    /** Reintenta las devoluciones pendientes. Se llama cada hora desde el servidor. */
    settleRefunds: () => orders.settleRefunds(),
    settleIntents: () => orders.settleIntents(),
    /** Las incidencias que el restaurante no contesta a tiempo pasan a soporte (SEG-28). */
    escalateClaims: () => orders.escalateClaims(),

    /** Cerrar un local propio, solo cuando ya no queda nada por cobrar de él (COM-28). */
    async closeVenue(ownerId: string, restaurantId: string): Promise<void> {
      await owners.owned(ownerId, restaurantId);
      if (await settlements.owes(ownerId, restaurantId)) throw new LumenError('ORDERS_OPEN');
      await owners.close(ownerId, restaurantId);
    },

    /**
     * Antes de una baja: con dinero por devolverle o por ingresarle no se cierra la cuenta, porque
     * se quedaría sin dueño (EST-45).
     */
    async assertSettled(accountId: string): Promise<void> {
      if ((await orders.owes(accountId)) || (await settlements.owes(accountId)))
        throw new LumenError('ORDERS_OPEN');
    },

    /** Copia de los datos de Comida de una cuenta (NUC-13): todo, no solo lo último. */
    async exportAccount(accountId: string) {
      const [saved, history, booked, liked, own, written, praised, waits, hosted, run] =
        await Promise.all([
          addresses.list(accountId),
          orders.list(accountId, EXPORT_MAX),
          reservations.list(accountId, EXPORT_MAX),
          restaurants.favorites(accountId),
          lists.list(accountId),
          reviews.mine(accountId),
          restaurants.recommendedNames(accountId),
          waiting.list(accountId),
          groups.hosted(accountId),
          owners.list(accountId),
        ]);
      const parts = [saved, history, booked, liked, own, written, praised, waits, hosted, run];
      if (!parts.some((part) => part.length)) return null;
      const venues = await Promise.all(
        run.map(async ({ id }) => ({
          ...(await owners.venue(accountId, id)),
          settlements: (await settlements.list(accountId, id)).settlements,
        })),
      );
      return {
        addresses: saved,
        orders: history,
        reservations: booked,
        favorites: liked.map((restaurant) => restaurant.name),
        lists: own.map(({ name, shared, restaurantIds }) => ({
          name,
          shared,
          restaurants: restaurantIds.length,
        })),
        reviews: written,
        recommendations: praised,
        waitlist: waits.map(({ restaurantName, date, time, partySize }) => ({
          restaurant: restaurantName,
          date,
          time,
          partySize,
        })),
        groups: hosted,
        venues,
      };
    },

    /**
     * Baja de la cuenta (NUC-14): fuera direcciones, favoritos y reseñas; los pedidos y las reservas
     * quedan sin datos de entrega ni notas.
     */
    async purgeAccount(accountId: string): Promise<void> {
      await addresses.purge(accountId);
      await orders.purge(accountId);
      await restaurants.purge(accountId);
      await reviews.purge(accountId);
      await reservations.purge(accountId);
      await waiting.purge(accountId);
      await lists.purge(accountId);
      await owners.purge(accountId);
      await groups.purge(accountId);
    },
  };
}

export type Comida = ReturnType<typeof createComida>;
