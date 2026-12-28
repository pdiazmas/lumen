import { type CompanyStats } from '@lumen/contracts';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { CompanyService } from './companies';
import type { TrabajoContext } from './context';
import { signed } from './contract-state';
import { openAt } from './open-jobs';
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
    const [[open], [received], [agreed], rating] = await Promise.all([
      db
        .select({ total: count() })
        .from(jobs)
        .where(and(ofCompany, openAt(this.ctx.clock.now()))),
      db
        .select({ total: count() })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(and(ofCompany, isNull(applications.withdrawnAt))),
      db
        .select({
          total: count(),
          paidCents: sql<string>`coalesce(sum(coalesce(${contracts.workedHours}, ${contracts.hours}) * ${contracts.payCents}) filter (where ${contracts.paidAt} is not null), 0)`,
        })
        .from(contracts)
        .where(and(eq(contracts.companyId, companyId), signed)),
      this.ratings.ofCompanies([companyId]),
    ]);
    return {
      openJobs: open?.total ?? 0,
      applications: received?.total ?? 0,
      contractsSigned: agreed?.total ?? 0,
      paidCents: Number(agreed?.paidCents ?? 0),
      rating: rating.get(companyId) ?? null,
    };
  }
}
