import { AddressService } from './addresses';
import type { ComidaContext } from './context';
import { OrderService } from './orders';
import { RestaurantService } from './restaurants';
import { seedDemo } from './seed';

export * from './context';
export * as comidaSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `comida`. */
export const COMIDA_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pilar Comida (COM): restaurantes, carta, direcciones y pedidos pagados con la Cartera. */
export function createComida(ctx: ComidaContext) {
  const restaurants = new RestaurantService(ctx);
  const orders = new OrderService(ctx, restaurants);
  const addresses = new AddressService(ctx);
  return {
    ctx,
    restaurants,
    orders,
    addresses,
    /** Restaurantes inventados para desarrollo y pruebas; no se llama en producción. */
    seedDemo: () => seedDemo(ctx),
    /** Reintenta las devoluciones pendientes. Se llama cada hora desde el servidor. */
    settleRefunds: () => orders.settleRefunds(),

    /** Copia de los datos de Comida de una cuenta (NUC-13): direcciones y pedidos. */
    async exportAccount(accountId: string) {
      const [saved, history] = await Promise.all([
        addresses.list(accountId),
        orders.list(accountId),
      ]);
      return saved.length || history.length ? { addresses: saved, orders: history } : null;
    },

    /** Baja de la cuenta (NUC-14): fuera las direcciones; los pedidos quedan sin datos de entrega. */
    async purgeAccount(accountId: string): Promise<void> {
      await addresses.purge(accountId);
      await orders.purge(accountId);
    },
  };
}

export type Comida = ReturnType<typeof createComida>;
