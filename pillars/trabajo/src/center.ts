import { noticeOf, noticePerRef, type CenterSource, type Notice } from '@lumen/contracts';
import { and, desc, eq, gt, inArray, ne, or } from 'drizzle-orm';
import type { ApplicationService } from './applications';
import { MANAGERS } from './companies';
import type { TrabajoContext } from './context';
import type { ContractService } from './contracts';
import { activity, applications, contracts, jobs, members } from './schema';

const RECENT_MS = 7 * 24 * 3600_000;
const ROWS_MAX = 200;

/**
 * Lo que Trabajo aporta al centro del Núcleo (TRV-04). A quien busca: las candidaturas cuyo estado ha
 * cambiado esta semana, los contratos que esperan firma y las invitaciones a un equipo sin contestar.
 * A quien gestiona una empresa: las candidaturas nuevas de cada oferta y los contratos firmados o
 * rechazados.
 * Viaja el estado y a qué lleva; nada del texto de la oferta ni del contrato, ni quién se inscribe.
 */
export function trabajoCenterSource(
  ctx: TrabajoContext,
  applicationService: ApplicationService,
  contractService: ContractService,
): CenterSource {
  /** Invitaciones sin contestar, con la fecha en que se hicieron: el aviso se va al responder. */
  const invitations = (accountId: string) =>
    ctx.db
      .selectDistinctOn([members.companyId], { companyId: members.companyId, at: activity.at })
      .from(members)
      .innerJoin(
        activity,
        and(
          eq(activity.companyId, members.companyId),
          eq(activity.subjectId, members.accountId),
          eq(activity.action, 'miembro-invitado'),
        ),
      )
      .where(and(eq(members.accountId, accountId), members.pending))
      .orderBy(members.companyId, desc(activity.at));

  async function forManager(accountId: string, since: Date): Promise<Notice[]> {
    const managed = ctx.db
      .select({ id: members.companyId })
      .from(members)
      .where(
        and(
          eq(members.accountId, accountId),
          eq(members.pending, false),
          inArray(members.role, MANAGERS),
        ),
      );
    const [waiting, answered] = await Promise.all([
      ctx.db
        .select({ id: applications.id, ref: applications.jobId, at: applications.createdAt })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(
          and(
            inArray(jobs.companyId, managed),
            eq(applications.status, 'enviada'),
            gt(applications.createdAt, since),
          ),
        )
        .orderBy(desc(applications.id))
        .limit(ROWS_MAX),
      ctx.db
        .select({
          id: contracts.id,
          companyId: contracts.companyId,
          signedAt: contracts.workerSignedAt,
          cancelledAt: contracts.cancelledAt,
        })
        .from(contracts)
        .where(
          and(
            inArray(contracts.companyId, managed),
            ne(contracts.workerId, accountId),
            or(
              gt(contracts.workerSignedAt, since),
              and(eq(contracts.cancelledBy, 'trabajador'), gt(contracts.cancelledAt, since)),
            ),
          ),
        )
        .orderBy(desc(contracts.id))
        .limit(ROWS_MAX),
    ]);
    return [
      ...noticePerRef('trabajo.applicants', waiting),
      ...answered.map(({ id, companyId, signedAt, cancelledAt }) =>
        noticeOf('trabajo.signed', id, {
          ref: companyId,
          detail: signedAt ? 'firmado' : 'rechazado',
          at: signedAt ?? cancelledAt!,
        }),
      ),
    ];
  }

  return {
    topic: 'trabajo',
    async notices({ accountId }): Promise<Notice[]> {
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const [moved, unsigned, invited, managed] = await Promise.all([
        applicationService.movedSince(accountId, since),
        contractService.unsignedFor(accountId),
        invitations(accountId),
        forManager(accountId, since),
      ]);
      return [
        // El aviso se va al firmar.
        ...unsigned.map(({ id, at }) => noticeOf('trabajo.contract', id, { ref: id, at })),
        ...invited.map(({ companyId, at }) =>
          noticeOf('trabajo.invite', companyId, { ref: companyId, at }),
        ),
        ...moved.map((item) =>
          // El estado va en la clave: cada cambio es un aviso nuevo.
          noticeOf('trabajo.status', `${item.id}:${item.status}`, {
            ref: item.jobId,
            detail: item.status,
            at: item.updatedAt,
          }),
        ),
        ...managed,
      ];
    },
  };
}
