import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { and, eq, getTableName, isNull } from 'drizzle-orm';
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
  const [forms, activity, teams, ratings, rows] = await Promise.all([
    db
      .select({ job: s.jobs.title, questions: s.jobs.questions, form: s.applications })
      .from(s.applications)
      .innerJoin(s.jobs, eq(s.jobs.id, s.applications.jobId))
      .where(and(eq(s.applications.candidateId, accountId), isNull(s.applications.withdrawnAt))),
    db
      .select({ row: s.activity, company: s.companies.name })
      .from(s.activity)
      .innerJoin(s.companies, eq(s.companies.id, s.activity.companyId))
      .where(eq(s.activity.actorId, accountId)),
    db
      .select({ company: s.companies.name, role: s.members.role, pending: s.members.pending })
      .from(s.members)
      .innerJoin(s.companies, eq(s.companies.id, s.members.companyId))
      .where(eq(s.members.accountId, accountId)),
    db
      .select({ job: s.contracts.jobTitle, rating: s.ratings })
      .from(s.ratings)
      .innerJoin(s.contracts, eq(s.contracts.id, s.ratings.contractId))
      .where(eq(s.contracts.workerId, accountId)),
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
    })),
    // De a quién se invitó o se quitó solo consta que se hizo: ese dato es de la otra persona.
    companyActivity: activity.map(({ company, row }) => ({
      company,
      action: row.action,
      subject: row.subjectId && row.subjectId !== accountId ? '' : row.subject,
      at: row.at,
    })),
    teams,
    ratings: ratings.map(({ job, rating: { side, stars, comment, at } }) => ({
      job,
      by: side,
      stars,
      comment,
      at,
    })),
  };
}
