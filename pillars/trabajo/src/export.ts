import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { and, eq, getTableName, isNotNull, isNull, or } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { TrabajoContext } from './context';
import * as s from './schema';

/** Tablas con datos de la cuenta que no salen en ninguna lista de Trabajo, y de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  reports: [s.reports, s.reports.reporterId],
};

export const TRABAJO_COPY: CopyCoverage = {
  included: [
    ...Object.values(OWN).map(([table]) => getTableName(table)),
    ...[
      'applications',
      'activity',
      'profiles',
      'alerts',
      'cover_letters',
      'contracts',
      'ratings',
      'members',
      'companies',
    ],
  ],
  omitted: { jobs: 'las ofertas son de la empresa; las pone y las quita su equipo' },
};

/** Lo que las listas de la app no enseñan: cartas y respuestas enviadas, equipos y valoraciones. */
export async function exportTrabajoRows({ db }: TrabajoContext, accountId: string) {
  const [forms, activity, teams, ratings, discarded, rows] = await Promise.all([
    db
      .select({ job: s.jobs.title, questions: s.jobs.questions, form: s.applications })
      .from(s.applications)
      .innerJoin(s.jobs, eq(s.jobs.id, s.applications.jobId))
      .where(and(eq(s.applications.candidateId, accountId), isNull(s.applications.withdrawnAt))),
    db
      .select({ row: s.activity, company: s.companies.name })
      .from(s.activity)
      .innerJoin(s.companies, eq(s.companies.id, s.activity.companyId))
      // También lo que otros apuntaron sobre ella: que la invitaron o la quitaron.
      .where(or(eq(s.activity.actorId, accountId), eq(s.activity.subjectId, accountId))),
    db
      .select({ company: s.companies, role: s.members.role, pending: s.members.pending })
      .from(s.members)
      .innerJoin(s.companies, eq(s.companies.id, s.members.companyId))
      .where(eq(s.members.accountId, accountId)),
    db
      .select({ job: s.contracts.jobTitle, rating: s.ratings })
      .from(s.ratings)
      .innerJoin(s.contracts, eq(s.contracts.id, s.ratings.contractId))
      .where(eq(s.contracts.workerId, accountId)),
    db
      .select({
        job: s.jobs.title,
        company: s.companies.name,
        status: s.applications.status,
        withdrawnAt: s.applications.withdrawnAt,
      })
      .from(s.applications)
      .innerJoin(s.jobs, eq(s.jobs.id, s.applications.jobId))
      .innerJoin(s.companies, eq(s.companies.id, s.jobs.companyId))
      .where(and(eq(s.applications.candidateId, accountId), isNotNull(s.applications.withdrawnAt))),
    collectExport(OWN, ([table, owner]) => db.select().from(table).where(eq(owner, accountId))),
  ]);
  return {
    ...rows,
    applicationForms: forms.map(({ job, questions, form }) => ({
      job,
      coverLetter: form.coverLetter,
      answers: form.answers.map(({ questionId, answer }) => ({
        question: questions.find((question) => question.id === questionId)?.text ?? '',
        answer,
      })),
      createdAt: form.createdAt,
      ...(form.respondedAt ? { respondedAt: form.respondedAt } : {}),
      // Lo único que sigue viendo la empresa de quien descartó, como estaba ese día.
      ...(form.discardedAs ? { keptByCompany: form.discardedAs } : {}),
    })),
    // De a quién se invitó o se quitó solo consta que se hizo: ese dato es de la otra persona.
    companyActivity: activity.map(({ company, row }) => ({
      company,
      action: row.action,
      byMe: row.actorId === accountId,
      subject: row.subjectId && row.subjectId !== accountId ? '' : row.subject,
      at: row.at,
    })),
    teams: teams.map(({ company, role, pending }) => ({
      company: company.name,
      role,
      pending,
      // Lo que se publicó de ella lo escribió quien responde.
      ...(role === 'propietario'
        ? { sector: company.sector, city: company.city, description: company.description }
        : {}),
    })),
    discardedApplications: discarded,
    ratings: ratings.map(({ job, rating: { side, stars, comment, at } }) => ({
      job,
      by: side,
      stars,
      ...(comment ? { comment } : {}),
      at,
    })),
  };
}
