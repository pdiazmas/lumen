import type { CenterSource, Notice } from '@lumen/contracts';
import type { ApplicationService } from './applications';
import type { TrabajoContext } from './context';

const RECENT_MS = 7 * 24 * 3600_000;

/**
 * Lo que Trabajo aporta al centro del Núcleo (TRV-04): las candidaturas propias cuyo estado ha
 * cambiado esta semana. Viaja el estado y la oferta a la que lleva; nada del texto de la oferta.
 */
export function trabajoCenterSource(
  ctx: TrabajoContext,
  applications: ApplicationService,
): CenterSource {
  return {
    topic: 'trabajo',

    async notices({ accountId }): Promise<Notice[]> {
      const since = ctx.clock.now().getTime() - RECENT_MS;
      const sent = await applications.list(accountId);
      return sent
        .filter((item) => item.status !== 'enviada' && Date.parse(item.updatedAt) >= since)
        .map((item) => ({
          // El estado va en el id: cada cambio es un aviso nuevo.
          id: `trabajo.status:${item.id}:${item.status}`,
          topic: 'trabajo',
          kind: 'trabajo.status',
          actors: [],
          others: 0,
          ref: item.job.id,
          detail: item.status,
          at: item.updatedAt,
        }));
    },
  };
}
