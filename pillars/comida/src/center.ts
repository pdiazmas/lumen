import type { CenterSource, Notice } from '@lumen/contracts';
import type { ComidaContext } from './context';
import type { OrderService } from './orders';
import type { OwnerService } from './owners';
import type { ReservationService } from './reservations';
import type { WaitlistService } from './waitlist';

/** Lo ya resuelto se avisa durante estos días. */
const RESOLVED_DAYS = 7;
/** Avisos de cada clase que caben en el centro. */
const NOTICES_MAX = 20;

interface Sources {
  waitlist: WaitlistService;
  reservations: ReservationService;
  orders: OrderService;
  owners: OwnerService;
}

/**
 * Lo que Comida aporta al centro del Núcleo (TRV-04): horas que se esperaban y ya tienen sitio
 * (COM-31), mesas y pedidos que ha anulado el restaurante, incidencias decididas y, a quien lleva un
 * local, los pedidos por preparar y las incidencias por contestar (COM-28).
 */
export function comidaCenterSource(ctx: ComidaContext, sources: Sources): CenterSource {
  const notice = (
    kind: Extract<Notice['kind'], `comida.${string}`>,
    id: string,
    ref: string,
    at: Date | string | null,
    detail: string | null = null,
  ): Notice => ({
    id: `${kind}:${id}`,
    topic: 'comida',
    kind,
    actors: [],
    others: 0,
    ref,
    // Solo el día y la hora, o nada: el nombre del local y de los platos no sale de Comida.
    detail,
    at: new Date(at ?? ctx.clock.now()).toISOString(),
  });

  return {
    topic: 'comida',

    async notices({ accountId }): Promise<Notice[]> {
      const recent = new Date(ctx.clock.now().getTime() - RESOLVED_DAYS * 86_400_000);
      const [openings, bookings, resolved, venues] = await Promise.all([
        sources.waitlist.openings(accountId),
        sources.reservations.cancelledByVenue(accountId),
        sources.orders.resolvedSince(accountId, recent),
        sources.owners.pending(accountId),
      ]);
      return [
        // Sigue ahí mientras haya sitio y no se reserve o se deje la espera.
        openings.map(({ entry, since }) =>
          notice(
            'comida.table',
            entry.id,
            entry.restaurantId,
            since,
            `${entry.date}T${entry.time}`,
          ),
        ),
        bookings.map((row) => notice('comida.booking', row.id, row.restaurantId, row.cancelledAt)),
        resolved.rejected.map(({ id, at }) => notice('comida.rejected', id, id, at)),
        resolved.answered.map(({ id, at }) => notice('comida.issue', id, id, at)),
        venues.flatMap(({ restaurantId, orders }) =>
          orders.map((order) => notice('comida.order', order.id, restaurantId, order.createdAt)),
        ),
        venues.flatMap(({ restaurantId, claims }) =>
          claims.map((claim) =>
            notice('comida.claim', claim.orderId, restaurantId, claim.createdAt),
          ),
        ),
      ].flatMap((list) => list.slice(0, NOTICES_MAX));
    },
  };
}
