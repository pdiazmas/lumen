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

export * from './context';
export * as comidaSchema from './schema';
import { WaitlistService } from './waitlist';

/** Carpeta con las migraciones SQL del esquema `comida`. */
export const COMIDA_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pilar Comida (COM): restaurantes, carta, direcciones y pedidos pagados con la Cartera. */
export function createComida(ctx: ComidaContext) {
  const reviews = new ReviewService(ctx);
  const restaurants = new RestaurantService(ctx, reviews);
  const home = new HomeService(ctx, restaurants);
  const reservations = new ReservationService(ctx, restaurants);
  const waiting = new WaitlistService(ctx, reservations);
  const groups = new GroupOrderService(ctx, restaurants);
  const orders = new OrderService(ctx, restaurants, groups);
  const addresses = new AddressService(ctx);
  const owners = new OwnerService(ctx, reviews, orders);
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
    owners,
    settlements,
    /** Restaurantes inventados para desarrollo y pruebas; no se llama en producción. */
    seedDemo: () => seedDemo(ctx),
    demoVenueId: (name: string) => demoVenueId(ctx, name),
    /** Reintenta las devoluciones pendientes. Se llama cada hora desde el servidor. */
    settleRefunds: () => orders.settleRefunds(),

    /** Copia de los datos de Comida de una cuenta (NUC-13). */
    async exportAccount(accountId: string) {
      const [saved, history, booked, liked] = await Promise.all([
        addresses.list(accountId),
        orders.list(accountId),
        reservations.list(accountId),
        restaurants.favorites(accountId),
      ]);
      if (!saved.length && !history.length && !booked.length && !liked.length) return null;
      return {
        addresses: saved,
        orders: history,
        reservations: booked,
        favorites: liked.map((restaurant) => restaurant.name),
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
      await owners.purge(accountId);
      await groups.purge(accountId);
    },
  };
}

export type Comida = ReturnType<typeof createComida>;
