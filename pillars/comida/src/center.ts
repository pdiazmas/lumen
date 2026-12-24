import type { CenterSource, Notice } from '@lumen/contracts';
import type { ComidaContext } from './context';
import type { WaitlistService } from './waitlist';

/**
 * Lo que Comida aporta al centro del Núcleo (TRV-04, COM-31): las horas que se esperaban y ya
 * tienen sitio. El aviso sigue ahí mientras haya sitio y no se reserve o se deje la espera.
 */
export function comidaCenterSource(ctx: ComidaContext, waitlist: WaitlistService): CenterSource {
  return {
    topic: 'comida',

    async notices({ accountId }): Promise<Notice[]> {
      const at = ctx.clock.now().toISOString();
      const entries = await waitlist.list(accountId);
      return entries
        .filter((entry) => entry.free)
        .map((entry) => ({
          id: `comida.table:${entry.id}`,
          topic: 'comida',
          kind: 'comida.table',
          actors: [],
          others: 0,
          ref: entry.restaurantId,
          // Solo la hora: el nombre del local no sale de Comida.
          detail: entry.time,
          at,
        }));
    },
  };
}
