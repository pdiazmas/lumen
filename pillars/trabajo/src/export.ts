import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { eq, getTableName } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { TrabajoContext } from './context';
import * as s from './schema';

/** Tablas con datos de la cuenta que no salen en ninguna lista de Trabajo, y de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  applicationForms: [s.applications, s.applications.candidateId],
  reports: [s.reports, s.reports.reporterId],
  companyActivity: [s.activity, s.activity.actorId],
};

export const TRABAJO_COPY: CopyCoverage = {
  included: [
    ...Object.values(OWN).map(([table]) => getTableName(table)),
    ...['profiles', 'alerts', 'cover_letters', 'contracts', 'ratings', 'members', 'companies'],
  ],
  omitted: { jobs: 'las ofertas son de la empresa; las pone y las quita su equipo' },
};

/** Lo que las listas de la app no enseñan: cartas y respuestas enviadas, equipos y valoraciones. */
export async function exportTrabajoRows({ db }: TrabajoContext, accountId: string) {
  const [teams, ratings, rows] = await Promise.all([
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
