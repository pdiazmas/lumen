import type { CompanyStats } from '@lumen/contracts';
import { and, count, eq, isNotNull, sql } from 'drizzle-orm';
import type { CompanyService } from './companies';
import type { TrabajoContext } from './context';
import { openOn } from './jobs';
import { workDay } from './localtime';
import type { RatingService } from './ratings';
import { applications, contracts, jobs } from './schema';

/** Analítica del negocio (EMP-03): lo que una empresa ve de sus ofertas, sin datos de candidatos. */
export class StatsService {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly companies: CompanyService,
    private readonly ratings: RatingService,
  ) {}

  async ofCompany(actorId: string, companyId: string): Promise<CompanyStats> {
    await this.companies.assertManager(actorId, companyId);
    const { db } = this.ctx;
    const ofCompany = eq(jobs.companyId, companyId);
    const [[open], [received], [signed], rating] = await Promise.all([
      db
        .select({ total: count() })
        .from(jobs)
        .where(and(ofCompany, openOn(workDay(this.ctx.clock.now())))),
      db
        .select({ total: count() })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(ofCompany),
      db
        .select({
          total: count(),
          paidCents: sql<string>`coalesce(sum(${contracts.hours} * ${contracts.payCents}) filter (where ${contracts.paidAt} is not null), 0)`,
        })
        .from(contracts)
        .where(and(eq(contracts.companyId, companyId), isNotNull(contracts.workerSignedAt))),
      this.ratings.ofCompanies([companyId]),
    ]);
    return {
      openJobs: open?.total ?? 0,
      applications: received?.total ?? 0,
      contractsSigned: signed?.total ?? 0,
      paidCents: Number(signed?.paidCents ?? 0),
      rating: rating.get(companyId) ?? null,
    };
  }
}
