import type { CenterSource, Notice } from '@lumen/contracts';
import { and, count, eq, gte, inArray, isNotNull, isNull, max, or } from 'drizzle-orm';
import type { ApplicationService } from './applications';
import { unsigned, type CompanyService } from './companies';
import type { TrabajoContext } from './context';
import { applications, companies, contracts, jobs, members } from './schema';

const RECENT_MS = 7 * 24 * 3600_000;

type Base = Pick<Notice, 'id' | 'kind' | 'ref' | 'detail'> & { at: Date; others?: number };
const notice = ({ at, others = 0, ...base }: Base): Notice => ({
  ...base,
  topic: 'trabajo',
  actors: [],
  others,
  at: at.toISOString(),
});

/**
 * Lo que Trabajo aporta al centro del Núcleo (TRV-04), de la última semana. A quien busca empleo:
 * cambios de sus candidaturas, contratos por firmar e invitaciones a un equipo. A quien gestiona una
 * empresa: candidatos sin mirar y respuestas a sus contratos. Nunca viaja el nombre de un candidato.
 */
export function trabajoCenterSource(
  ctx: TrabajoContext,
  applicationService: ApplicationService,
  companyService: CompanyService,
): CenterSource {
  const personal = async (accountId: string, since: Date): Promise<Notice[]> => {
    const [moved, offered, invited] = await Promise.all([
      applicationService.movedSince(accountId, since),
      ctx.db
        .select({ id: contracts.id, at: contracts.companySignedAt })
        .from(contracts)
        .where(
          and(eq(contracts.workerId, accountId), unsigned, gte(contracts.companySignedAt, since)),
        ),
      ctx.db
        .select({ id: companies.id, name: companies.name, at: members.invitedAt })
        .from(members)
        .innerJoin(companies, eq(companies.id, members.companyId))
        .where(
          and(
            eq(members.accountId, accountId),
            eq(members.pending, true),
            gte(members.invitedAt, since),
          ),
        ),
    ]);
    return [
      ...moved.map((item) =>
        notice({
          // El estado va en el id: cada cambio es un aviso nuevo.
          id: `trabajo.status:${item.id}:${item.status}`,
          kind: 'trabajo.status',
          ref: item.jobId,
          detail: item.status,
          at: item.updatedAt,
        }),
      ),
      ...offered.map(({ id, at }) =>
        notice({
          id: `trabajo.contract:${id}`,
          kind: 'trabajo.contract',
          ref: id,
          detail: null,
          at,
        }),
      ),
      ...invited.map(({ id, name, at }) =>
        notice({
          id: `trabajo.invitation:${id}:${at!.getTime()}`,
          kind: 'trabajo.invitation',
          ref: id,
          detail: name,
          at: at!,
        }),
      ),
    ];
  };

  const managing = async (accountId: string, since: Date): Promise<Notice[]> => {
    const managed = await companyService.managedIds(accountId);
    if (!managed.length) return [];
    const [waiting, answered] = await Promise.all([
      ctx.db
        .select({ jobId: jobs.id, total: count(), at: max(applications.createdAt) })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(
          and(
            inArray(jobs.companyId, managed),
            eq(applications.status, 'enviada'),
            gte(applications.createdAt, since),
          ),
        )
        .groupBy(jobs.id),
      ctx.db
        .select()
        .from(contracts)
        .where(
          and(
            inArray(contracts.companyId, managed),
            or(
              and(isNotNull(contracts.workerSignedAt), gte(contracts.workerSignedAt, since)),
              and(
                eq(contracts.cancelledBy, 'trabajador'),
                isNull(contracts.workerSignedAt),
                gte(contracts.cancelledAt, since),
              ),
            ),
          ),
        ),
    ]);
    return [
      ...waiting.map(({ jobId, total, at }) =>
        notice({
          id: `trabajo.applicants:${jobId}:${at!.getTime()}`,
          kind: 'trabajo.applicants',
          ref: jobId,
          detail: null,
          others: total,
          at: at!,
        }),
      ),
      ...answered
        .filter((row) => row.workerId !== accountId)
        .map((row) =>
          notice({
            id: `trabajo.signed:${row.id}`,
            kind: 'trabajo.signed',
            ref: row.companyId,
            detail: row.workerSignedAt ? 'firmado' : 'rechazado',
            at: row.workerSignedAt ?? row.cancelledAt!,
          }),
        ),
    ];
  };

  return {
    topic: 'trabajo',
    async notices({ accountId }): Promise<Notice[]> {
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const parts = await Promise.all([personal(accountId, since), managing(accountId, since)]);
      return parts.flat();
    },
  };
}
