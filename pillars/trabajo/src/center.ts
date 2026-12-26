import type { CenterSource, Notice } from '@lumen/contracts';
import type { ApplicationService } from './applications';
import type { TrabajoContext } from './context';
import type { ContractService } from './contracts';

const RECENT_MS = 7 * 24 * 3600_000;

/**
 * Lo que Trabajo aporta al centro del Núcleo (TRV-04): las candidaturas propias cuyo estado ha
 * cambiado esta semana y los contratos que esperan firma. Viaja el estado y la oferta a la que
 * lleva; nada del texto de la oferta ni del contrato.
 */
export function trabajoCenterSource(
  ctx: TrabajoContext,
  applications: ApplicationService,
  contracts: ContractService,
): CenterSource {
  return {
    topic: 'trabajo',

    async notices({ accountId }): Promise<Notice[]> {
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const [moved, unsigned] = await Promise.all([
        applications.movedSince(accountId, since),
        contracts.unsignedFor(accountId),
      ]);
      const statuses = moved.map((item) => ({
        // El estado va en el id: cada cambio es un aviso nuevo.
        id: `trabajo.status:${item.id}:${item.status}`,
        topic: 'trabajo' as const,
        kind: 'trabajo.status' as const,
        actors: [],
        others: 0,
        ref: item.jobId,
        detail: item.status,
        at: item.updatedAt.toISOString(),
      }));
      // El aviso se va al firmar.
      const waiting = unsigned.map(({ id, at }) => ({
        id: `trabajo.contract:${id}`,
        topic: 'trabajo' as const,
        kind: 'trabajo.contract' as const,
        actors: [],
        others: 0,
        ref: id,
        detail: null,
        at: at.toISOString(),
      }));
      return [...waiting, ...statuses];
    },
  };
}
