import type { CenterSource, Notice } from '@lumen/contracts';
import type { OrderService } from './orders';
import type { WaitlistService } from './waitlist';

/**
 * Lo que Comida aporta al centro del Núcleo (TRV-04, COM-31): las horas que se esperaban y ya
 * tienen sitio. El aviso sigue ahí mientras haya sitio y no se reserve o se deje la espera. También, un
 * mes, el «no llegó» que soporte no ha devuelto: el devuelto ya lo dice Banco (JOR-04).
 */
export function comidaCenterSource(waitlist: WaitlistService, orders: OrderService): CenterSource {
  return {
    topic: 'comida',

    async notices({ accountId }): Promise<Notice[]> {
      const [openings, denied] = await Promise.all([
        waitlist.openings(accountId),
        orders.denied(accountId),
      ]);
      const answers = denied.map(({ orderId, at }): Notice => ({
        id: `comida.denied:${orderId}`,
        topic: 'comida',
        kind: 'comida.denied',
        actors: [],
        others: 0,
        ref: orderId,
        detail: null,
        at: at!.toISOString(),
      }));
      const tables = openings.map(({ entry, since }): Notice => ({
        id: `comida.table:${entry.id}`,
        topic: 'comida',
        kind: 'comida.table',
        actors: [],
        others: 0,
        ref: entry.restaurantId,
        // Solo el día y la hora: el nombre del local no sale de Comida.
        detail: `${entry.date}T${entry.time}`,
        at: since.toISOString(),
      }));
      return [...tables, ...answers];
    },
  };
}
