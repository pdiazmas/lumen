import { AlertService } from './alerts';
import { ApplicationService } from './applications';
import { CompanyService } from './companies';
import type { TrabajoContext } from './context';
import { ContractService } from './contracts';
import { JobService } from './jobs';
import { ProfileService } from './profiles';
import { RatingService } from './ratings';
import { linkDemoVenue, seedDemo } from './seed';
import { StatsService } from './stats';

export * from './context';
export * as trabajoSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `trabajo`. */
export const TRABAJO_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pilar Trabajo (TRA): perfil profesional, ofertas, candidaturas, alertas y empresas. */
export function createTrabajo(ctx: TrabajoContext) {
  const profiles = new ProfileService(ctx);
  const companies = new CompanyService(ctx, profiles);
  const ratings = new RatingService(ctx);
  const jobs = new JobService(ctx, companies, profiles, ratings);
  const applications = new ApplicationService(ctx, jobs, companies, profiles, ratings);
  const contracts = new ContractService(ctx, jobs, companies, profiles);
  const alerts = new AlertService(ctx, jobs);
  return {
    ctx,
    profiles,
    companies,
    jobs,
    applications,
    alerts,
    contracts,
    stats: new StatsService(ctx, companies, ratings),
    /** Empresas y ofertas inventadas para desarrollo y pruebas; no se llama en producción. */
    seedDemo: () => seedDemo(ctx),
    linkDemoVenue: (name: string, restaurantId: string) => linkDemoVenue(ctx, name, restaurantId),

    /** Copia de los datos de Trabajo de una cuenta (NUC-13): perfil, candidaturas y alertas. */
    async exportAccount(accountId: string) {
      const [profile, sent, saved, signed] = await Promise.all([
        profiles.get(accountId),
        applications.list(accountId),
        alerts.list(accountId),
        contracts.listMine(accountId),
      ]);
      if (!profile && !sent.length && !saved.length && !signed.length) return null;
      return {
        profile: profile ? [profile] : [],
        applications: sent.map(({ job, status, createdAt }) => ({
          job: job.title,
          company: job.company.name,
          status,
          createdAt,
        })),
        alerts: saved.map(({ query }) => query),
        contracts: signed.map(
          ({ id: _id, side: _side, companyId: _company, ...contract }) => contract,
        ),
      };
    },

    /** Baja de la cuenta (NUC-14): fuera perfil, candidaturas, alertas, denuncias y membresías. */
    async purgeAccount(accountId: string): Promise<void> {
      await applications.purge(accountId);
      await alerts.purge(accountId);
      await jobs.purge(accountId);
      await contracts.purge(accountId);
      await companies.purge(accountId);
      await profiles.purge(accountId);
    },
  };
}

export type Trabajo = ReturnType<typeof createTrabajo>;
