import {
  noticeOf,
  workDay,
  type CenterSource,
  type ContractSide,
  type Notice,
} from '@lumen/contracts';
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  max,
  ne,
  notExists,
  or,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { ApplicationService } from './applications';
import { MANAGERS, type CompanyService } from './companies';
import type { TrabajoContext } from './context';
import { overdue, payable } from './contract-state';
import type { ContractService } from './contracts';
import { withAccount } from './debts';
import { notPast } from './open-jobs';
import { activity, applications, companies, contracts, jobs, members } from './schema';

const RECENT_MS = 7 * 24 * 3600_000;
const ROWS_MAX = 200;
const newer = alias(contracts, 'newer');

/** Qué ha contestado la persona a su contrato. */
function outcome(row: Record<'signedAt' | 'askedAt' | 'cancelledAt', Date | null>): string {
  if (!row.cancelledAt) return 'firmado';
  if (!row.signedAt) return 'rechazado';
  return row.askedAt ? 'acordado' : 'renuncia';
}

/**
 * Lo que Trabajo aporta al centro del Núcleo (TRV-04). A quien busca: las candidaturas cuyo estado ha
 * cambiado esta semana o cuya oferta se ha cerrado sin decidir, los contratos que esperan firma y las invitaciones a un equipo sin contestar.
 * A quien gestiona una empresa: las candidaturas nuevas de cada oferta, los contratos firmados o
 * rechazados, los turnos por pagar y las ofertas retiradas por denuncias.
 * Viaja el estado y a qué lleva; nada del texto de la oferta ni del contrato, ni quién se inscribe.
 */
export function trabajoCenterSource(
  ctx: TrabajoContext,
  applicationService: ApplicationService,
  contractService: ContractService,
  companyService: CompanyService,
): CenterSource {
  /** Invitaciones sin contestar, con la fecha en que se hicieron: el aviso se va al responder. */
  const invitations = async (accountId: string) => {
    const pending = await ctx.db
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
    const blocked = await companyService.blockedWith(
      accountId,
      pending.map((row) => row.companyId),
    );
    return pending.filter((row) => !blocked.has(row.companyId));
  };

  /** Empresas que le ofrecen pasar a ser suyas, sin contestar (EMP-01). */
  const offered = (accountId: string) =>
    ctx.db
      .select({ companyId: members.companyId, at: members.offeredAt })
      .from(members)
      .where(and(eq(members.accountId, accountId), isNotNull(members.offeredAt)));

  /** Empresas que han pasado a ser suyas: se la han dado, o quien respondía de ella se ha ido. */
  const received = (accountId: string, since: Date) =>
    ctx.db
      .select({ id: activity.id, companyId: activity.companyId, at: activity.at })
      .from(activity)
      .innerJoin(
        members,
        and(eq(members.companyId, activity.companyId), eq(members.accountId, activity.subjectId)),
      )
      .where(
        and(
          eq(activity.subjectId, accountId),
          inArray(activity.action, ['propiedad-heredada', 'propiedad-traspasada']),
          eq(members.role, 'propietario'),
          gt(activity.at, since),
        ),
      )
      .orderBy(desc(activity.id))
      .limit(ROWS_MAX);

  /** Lo que la empresa ha hecho con mis contratos: anular uno, o pedirme anular el que ya firmé. */
  const voided = (accountId: string, since: Date) =>
    ctx.db
      .select({
        id: contracts.id,
        applicationId: contracts.applicationId,
        askedAt: contracts.releaseAskedAt,
        cancelledAt: contracts.cancelledAt,
      })
      .from(contracts)
      .where(
        and(
          eq(contracts.workerId, accountId),
          or(
            and(
              eq(contracts.cancelledBy, 'empresa'),
              gt(contracts.cancelledAt, since),
              // Si ya le ha enviado otro, lo que importa es el nuevo.
              notExists(
                ctx.db
                  .select({ id: newer.id })
                  .from(newer)
                  .where(
                    and(
                      eq(newer.applicationId, contracts.applicationId),
                      isNull(newer.cancelledAt),
                    ),
                  ),
              ),
            ),
            and(
              isNotNull(contracts.releaseAskedAt),
              isNull(contracts.cancelledAt),
              isNull(contracts.paidAt),
            ),
          ),
        ),
      )
      .orderBy(desc(contracts.id))
      .limit(ROWS_MAX);

  /** Turnos en los que la otra parte dice que las horas fueron otras: hay que contestar. */
  const otherHours = (by: ContractSide, mine: SQL) =>
    ctx.db
      .select({
        id: contracts.id,
        companyId: contracts.companyId,
        hours: contracts.askedHours,
        at: contracts.askedHoursAt,
      })
      .from(contracts)
      .where(
        and(
          mine,
          eq(contracts.askedHoursBy, by),
          isNull(contracts.paidAt),
          isNull(contracts.cancelledAt),
        ),
      )
      .orderBy(desc(contracts.id))
      .limit(ROWS_MAX);

  /** Un aviso por empresa que debe turnos ya pasados; se va al pagarlos. */
  async function owed(unpaid: (typeof contracts.$inferSelect)[]): Promise<Notice[]> {
    // A quien no tiene cuenta en Banco no se le puede pagar: recordarlo no sirve de nada.
    const reachable = await withAccount(
      ctx,
      unpaid.map((row) => row.workerId),
    );
    const ready = unpaid.filter((row) => reachable.has(row.workerId));
    return [...new Set(ready.map((row) => row.companyId))].map((companyId) => {
      const [last, ...others] = ready.filter((row) => row.companyId === companyId);
      return noticeOf('trabajo.owed', last!.id, {
        ref: companyId,
        others: others.length,
        at: new Date(`${last!.startsOn}T22:00:00Z`),
      });
    });
  }

  /** Mis turnos hechos que no me pueden pagar: me falta la cuenta, o la empresa ha cerrado. */
  async function uncollected(accountId: string, since: Date): Promise<Notice[]> {
    const mine = await ctx.db
      .select({ contract: contracts, closedAt: companies.closedAt })
      .from(contracts)
      .innerJoin(companies, eq(companies.id, contracts.companyId))
      .where(and(eq(contracts.workerId, accountId), payable(workDay(ctx.clock.now()))))
      .orderBy(desc(contracts.startsOn), desc(contracts.id))
      .limit(ROWS_MAX);
    if (!mine.length) return [];
    const [last, ...others] = mine.filter(({ closedAt }) => !closedAt);
    const stuck = last && !(await withAccount(ctx, [accountId])).has(accountId);
    return [
      // Se va al abrir la cuenta.
      ...(stuck
        ? [
            noticeOf('trabajo.collect', last.contract.id, {
              ref: last.contract.id,
              others: others.length,
              at: new Date(`${last.contract.startsOn}T22:00:00Z`),
            }),
          ]
        : []),
      ...mine.flatMap(({ contract, closedAt }) =>
        closedAt && closedAt > since
          ? [noticeOf('trabajo.unpaid', contract.id, { ref: contract.id, at: closedAt })]
          : [],
      ),
    ];
  }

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
    const [waiting, answered, hidden, unpaid, disputed] = await Promise.all([
      ctx.db
        // Por oferta y no por candidatura: una muy movida taparía a las demás.
        .select({
          ref: applications.jobId,
          total: count(),
          at: max(applications.createdAt),
        })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(
          and(
            inArray(jobs.companyId, managed),
            eq(applications.status, 'enviada'),
            gt(applications.createdAt, since),
          ),
        )
        .groupBy(applications.jobId)
        .orderBy(desc(max(applications.createdAt)))
        .limit(ROWS_MAX),
      ctx.db
        .select({
          id: contracts.id,
          companyId: contracts.companyId,
          signedAt: contracts.workerSignedAt,
          askedAt: contracts.releaseAskedAt,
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
      // Retirada sola por las denuncias: quien la publicó tiene que saberlo ya, no al ir a mirarla. De
      // lo que decide una persona avisa moderación.
      ctx.db
        .select({ id: jobs.id, at: jobs.hiddenAt })
        .from(jobs)
        .where(
          and(
            inArray(jobs.companyId, managed),
            isNotNull(jobs.hiddenAt),
            isNull(jobs.removedAt),
            notPast(ctx.clock.now()),
          ),
        )
        .orderBy(desc(jobs.hiddenAt))
        .limit(ROWS_MAX),
      ctx.db
        .select()
        .from(contracts)
        .where(
          and(
            inArray(contracts.companyId, managed),
            ne(contracts.workerId, accountId),
            overdue(workDay(ctx.clock.now())),
          ),
        )
        .orderBy(desc(contracts.startsOn), desc(contracts.id))
        .limit(ROWS_MAX),
      otherHours('trabajador', inArray(contracts.companyId, managed)),
    ]);
    return [
      ...disputed.map(({ id, companyId, hours, at }) =>
        noticeOf('trabajo.signed', `${id}:horas:${hours}`, {
          ref: companyId,
          detail: 'horas',
          at: at!,
        }),
      ),
      ...waiting.map(({ ref, total, at }) =>
        // Uno por oferta y día: inscribirse y retirarse sin parar no es un aviso cada vez.
        noticeOf('trabajo.applicants', `${ref}:${workDay(at!)}`, {
          ref,
          at: at!,
          others: total - 1,
        }),
      ),
      ...hidden.map(({ id, at }) => noticeOf('trabajo.hidden', id, { ref: id, at: at! })),
      ...(await owed(unpaid)),
      ...answered.map(({ id, companyId, signedAt, askedAt, cancelledAt }) =>
        // Renunciar después de firmar es otro aviso, no el de la firma que ya se leyó.
        noticeOf('trabajo.signed', signedAt && cancelledAt ? `${id}:renuncia` : id, {
          ref: companyId,
          detail: outcome({ signedAt, askedAt, cancelledAt }),
          at: cancelledAt ?? signedAt!,
        }),
      ),
    ];
  }

  return {
    topic: 'trabajo',
    async notices({ accountId }): Promise<Notice[]> {
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const [moved, ended, unsigned, invited, offers, given, wages, dropped, managed, hours] =
        await Promise.all([
          applicationService.movedSince(accountId, since),
          applicationService.closedSince(accountId, since),
          contractService.unsignedFor(accountId),
          invitations(accountId),
          offered(accountId),
          received(accountId, since),
          uncollected(accountId, since),
          voided(accountId, since),
          forManager(accountId, since),
          otherHours('empresa', eq(contracts.workerId, accountId)),
        ]);
      // Descartar anula el contrato que hubiera: con decir lo primero basta.
      const discarded = new Set(
        moved.filter((item) => item.status === 'descartada').map((item) => item.id),
      );
      return [
        // El aviso se va al firmar.
        ...unsigned.map(({ id, at }) => noticeOf('trabajo.contract', id, { ref: id, at })),
        ...invited.map(({ companyId, at }) =>
          noticeOf('trabajo.invite', companyId, { ref: companyId, at }),
        ),
        ...offers.map(({ companyId, at }) =>
          noticeOf('trabajo.invite', `${companyId}:traspaso`, {
            ref: companyId,
            detail: 'traspaso',
            at: at!,
          }),
        ),
        ...hours.map(({ id, hours: asked, at }) =>
          noticeOf('trabajo.voided', `${id}:horas:${asked}`, { ref: id, detail: 'horas', at: at! }),
        ),
        ...wages,
        ...given.map(({ id, companyId, at }) =>
          noticeOf('trabajo.owner', id, { ref: companyId, at }),
        ),
        ...dropped
          // De varios anulados por la misma candidatura, el último.
          .filter(
            (item, i) =>
              !discarded.has(item.applicationId) &&
              dropped.findIndex((other) => other.applicationId === item.applicationId) === i,
          )
          .map(({ id, askedAt, cancelledAt }) =>
            noticeOf('trabajo.voided', cancelledAt ? id : `${id}:peticion`, {
              ref: id,
              detail: cancelledAt ? 'anulado' : 'peticion',
              at: cancelledAt ?? askedAt!,
            }),
          ),
        ...moved.map((item) =>
          // El estado va en la clave: cada cambio es un aviso nuevo.
          noticeOf('trabajo.status', `${item.id}:${item.status}`, {
            ref: item.jobId,
            detail: item.status,
            at: item.updatedAt,
          }),
        ),
        // Cerrada sin decidir: quien espera respuesta tiene que saber que ya no la habrá.
        ...ended.map(({ id, jobId, at }) =>
          noticeOf('trabajo.closed', id, { ref: jobId, at: at! }),
        ),
        ...managed,
      ];
    },
  };
}
