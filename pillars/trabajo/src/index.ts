import { LumenError, type CvDocument, type Locale } from '@lumen/contracts';
import { AlertService } from './alerts';
import { ApplicationService } from './applications';
import { trabajoCenterSource } from './center';
import { CompanyService } from './companies';
import type { TrabajoContext } from './context';
import { ContractService } from './contracts';
import { cvFileName, cvPdf } from './cv';
import { JobService } from './jobs';
import { CoverLetterService } from './letters';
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
  const letters = new CoverLetterService(ctx);
  return {
    ctx,
    profiles,
    companies,
    jobs,
    applications,
    /** Avisos para el centro del Núcleo: candidaturas propias, contratos, equipo y candidatos nuevos. */
    center: trabajoCenterSource(ctx, applications, companies),
    alerts,
    letters,
    contracts,
    /** CV en PDF del perfil de una persona (TRA-02); sin perfil, «no encontrado». */
    async cv(accountId: string, lang: Locale): Promise<CvDocument> {
      const profile = await profiles.get(accountId);
      if (!profile) throw new LumenError('NOT_FOUND');
      return {
        fileName: cvFileName(profile),
        base64: Buffer.from(cvPdf(profile, lang)).toString('base64'),
      };
    },
    stats: new StatsService(ctx, companies, ratings),
    /** Empresas y ofertas inventadas para desarrollo y pruebas; no se llama en producción. */
    seedDemo: () => seedDemo(ctx),
    linkDemoVenue: (name: string, restaurantId: string) => linkDemoVenue(ctx, name, restaurantId),

    /** Copia de los datos de Trabajo de una cuenta (NUC-13), entera: ningún listado se corta. */
    async exportAccount(accountId: string) {
      const [profile, sent, saved, signed, written, received, mine, filed] = await Promise.all([
        profiles.get(accountId),
        applications.exported(accountId),
        alerts.list(accountId),
        contracts.listMine(accountId, null),
        letters.list(accountId),
        contracts.ratingsAbout(accountId),
        companies.mine(accountId),
        jobs.reportsBy(accountId),
      ]);
      const parts = [sent, saved, signed, written, received, mine, filed];
      if (!profile && parts.every((part) => !part.length)) return null;
      return {
        profile: profile ? [profile] : [],
        applications: sent,
        alerts: saved.map(({ query }) => query),
        coverLetters: written.map(({ title, text }) => ({ title, text })),
        contracts: signed.map(
          ({ id: _id, side: _side, companyId: _company, ...contract }) => contract,
        ),
        ratings: received,
        companies: mine.map(({ name, role }) => ({ name, role })),
        reports: filed,
      };
    },

    /**
     * Antes de borrar la cuenta (NUC-14): quien es la única persona al frente de una empresa paga
     * primero los turnos que ya le han firmado. Después nadie podría hacerlo.
     */
    async assertSettled(accountId: string): Promise<void> {
      if (await contracts.hasUnpaid(await companies.soleOwned(accountId))) {
        throw new LumenError('SHIFTS_UNPAID');
      }
    },

    /** Baja de la cuenta (NUC-14): fuera perfil, candidaturas, alertas, denuncias y membresías. */
    async purgeAccount(accountId: string): Promise<void> {
      // Los contratos por firmar se dejan sin efecto antes de borrar las candidaturas.
      await contracts.purge(accountId);
      await applications.purge(accountId);
      await alerts.purge(accountId);
      await letters.purge(accountId);
      await jobs.purge(accountId);
      await companies.purge(accountId);
      await profiles.purge(accountId);
    },
  };
}

export type Trabajo = ReturnType<typeof createTrabajo>;
