import { isEmptyCopy, LumenError, WHOLE_COPY } from '@lumen/contracts';
import { AddressService } from './addresses';
import type { ComidaContext } from './context';
import { exportComidaRows } from './export';
import { GroupOrderService } from './groups';
import { HomeService } from './home';
import { ComidaModeration } from './moderation';
import { ClaimService } from './claims';
import { OrderService } from './orders';
import { PanelService } from './panel';
import { RefundService } from './refunds';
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
export { COMIDA_COPY } from './export';
export * as comidaSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `comida`. */
export const COMIDA_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pilar Comida (COM): restaurantes, carta, direcciones y pedidos pagados con la Cartera. */
export function createComida(ctx: ComidaContext) {
  const reviews = new ReviewService(ctx);
  const restaurants = new RestaurantService(ctx, reviews);
  const home = new HomeService(ctx, restaurants);
  const reservations = new ReservationService(ctx, restaurants);
  const waiting = new WaitlistService(ctx, reservations, restaurants);
  const lists = new FoodListService(ctx, restaurants);
  const groups = new GroupOrderService(ctx, restaurants);
  const refunds = new RefundService(ctx);
  const orders = new OrderService(ctx, restaurants, groups, refunds);
  const claims = new ClaimService(ctx, orders, groups, refunds);
  const addresses = new AddressService(ctx);
  const owners = new OwnerService(ctx, reviews, orders, claims, reservations);
  const panel = new PanelService(ctx, owners, claims, reservations);
  const settlements = new SettlementService(ctx, owners, groups);
  return {
    ctx,
    restaurants,
    home,
    groups,
    orders,
    claims,
    addresses,
    reviews,
    moderation: new ComidaModeration(ctx),
    reservations,
    waitlist: waiting,
    /** Avisos para el centro del Núcleo, a quien pide y a quien lleva un restaurante. */
    center: comidaCenterSource(ctx, waiting, claims),
    lists,
    owners,
    panel,
    settlements,
    /** Restaurantes inventados para desarrollo y pruebas; no se llama en producción. */
    seedDemo: () => seedDemo(ctx),
    demoVenueId: (name: string) => demoVenueId(ctx, name),
    /** Reintenta las devoluciones pendientes. Se llama cada hora desde el servidor. */
    settleRefunds: () => refunds.settle(),
    settleIntents: () => orders.settleIntents(),
    settlePayouts: () => settlements.settlePayouts(),
    /** Ingresa lo ya vendido a quien tiene la cuenta cerrada y no puede entrar a cobrarlo. */
    settleClosed: () => settlements.settleClosed(),
    /** Moderación ha cerrado la cuenta: se anula lo que tenía en marcha, como cliente y como local. */
    async cancelAccount(accountId: string): Promise<void> {
      await orders.cancelUnstarted(accountId);
      await reservations.cancelByLumen(accountId);
      await waiting.purge(accountId);
      await owners.cancelUnserved(accountId);
    },
    /** Lo que impide la baja: una incidencia sin resolver, una devolución por hacer o ventas por cobrar. */
    async assertSettled(accountId: string): Promise<void> {
      await orders.assertSettled(accountId);
      await settlements.cashOut(accountId);
    },
    /** Lo que pasa su plazo (docs/RETENCION.md): reseñas borradas, notas, direcciones y esperas. */
    async purgeExpired(): Promise<void> {
      await reviews.purgeDeleted();
      await reservations.purgeNotes();
      await waiting.purgePast();
      await orders.purgeDetails();
      await groups.purgeAddresses();
    },
    /** Las incidencias que el restaurante no contesta a tiempo pasan a soporte (SEG-28). */
    escalateClaims: () => claims.escalate(),

    /** Cerrar un local propio, solo cuando ya no queda nada por cobrar de él (COM-28). */
    async closeVenue(ownerId: string, restaurantId: string): Promise<void> {
      await owners.close(ownerId, restaurantId, async (tx) => {
        if (await settlements.owes(restaurantId, tx)) throw new LumenError('ORDERS_OPEN');
      });
    },

    /** Copia de los datos de Comida de una cuenta (NUC-13): todo, no solo lo último. */
    async exportAccount(accountId: string) {
      const [saved, history, booked, own, { listed, ...rows }] = await Promise.all([
        addresses.list(accountId),
        orders.list(accountId, WHOLE_COPY),
        reservations.list(accountId, WHOLE_COPY),
        lists.list(accountId),
        exportComidaRows(ctx, accountId),
      ]);
      const copy = {
        ...rows,
        addresses: saved,
        orders: history,
        reservations: booked,
        lists: own.map(({ id, name, shared }) => ({
          name,
          shared,
          restaurants: listed.filter(({ listId }) => listId === id).map((item) => item.name),
        })),
      };
      return isEmptyCopy(copy) ? null : copy;
    },

    /**
     * Baja de la cuenta (NUC-14): fuera direcciones, favoritos, reseñas y reservas; los pedidos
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
