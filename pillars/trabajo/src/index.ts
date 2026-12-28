import {
  isEmptyCopy,
  LumenError,
  WHOLE_COPY,
  type CvDocument,
  type Locale,
} from '@lumen/contracts';
import { ActivityLog } from './activity';
import { AlertService } from './alerts';
import { ApplicationService } from './applications';
import { trabajoCenterSource } from './center';
import { CompanyService } from './companies';
import { CompanyClosure } from './company-closure';
import type { TrabajoContext } from './context';
import { ContractService } from './contracts';
import { cvFileName, cvPdf } from './cv';
import { owedCents } from './debts';
import { exportTrabajoRows } from './export';
import { JobService } from './jobs';
import { CoverLetterService } from './letters';
import { TrabajoModeration } from './moderation';
import { ProfileService } from './profiles';
import { RatingService } from './ratings';
import { linkDemoVenue, seedDemo } from './seed';
import { StatsService } from './stats';

export * from './context';
export { TRABAJO_COPY } from './export';
export * as trabajoSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `trabajo`. */
export const TRABAJO_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pilar Trabajo (TRA): perfil profesional, ofertas, candidaturas, alertas y empresas. */
export function createTrabajo(ctx: TrabajoContext) {
  const profiles = new ProfileService(ctx);
  const records = new ActivityLog(ctx, profiles);
  const companies = new CompanyService(ctx, profiles, records);
  const closure = new CompanyClosure(ctx, profiles, records);
  const ratings = new RatingService(ctx);
  const jobs = new JobService(ctx, companies, profiles, ratings);
  const applications = new ApplicationService(ctx, jobs, companies, profiles, ratings);
  const contracts = new ContractService(ctx, jobs, companies, profiles);
  const alerts = new AlertService(ctx, jobs);
  const moderation = new TrabajoModeration(ctx, companies);
  const letters = new CoverLetterService(ctx);
  const owedWages = async (accountId: string) =>
    owedCents(ctx, accountId, await companies.ownedIds(accountId));
  return {
    ctx,
    profiles,
    companies,
    jobs,
    applications,
    /** Avisos para el centro del Núcleo, a quien busca trabajo y a quien gestiona una empresa. */
    center: trabajoCenterSource(ctx, applications, contracts, companies),
    alerts,
    letters,
    contracts,
    ratings,
    /** Denuncias de ofertas y decisiones del equipo sobre ellas (TRA-36, TRV-07). */
    moderation,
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
      const [profile, sent, saved, signed, written, rows] = await Promise.all([
        profiles.get(accountId),
        applications.list(accountId, undefined, WHOLE_COPY),
        alerts.list(accountId),
        contracts.listMine(accountId, undefined, WHOLE_COPY),
        letters.list(accountId),
        exportTrabajoRows(ctx, accountId),
      ]);
      const copy = {
        ...rows,
        profile: profile ? [profile] : [],
        applications: sent.applications.map(({ job, status, createdAt }) => ({
          job: job.title,
          company: job.company.name,
          status,
          createdAt,
        })),
        alerts: saved.map(({ query }) => query),
        coverLetters: written.map(({ title, text }) => ({ title, text })),
        contracts: signed.contracts.map(
          ({ id: _id, side: _side, companyId: _company, ...contract }) => contract,
        ),
      };
      return isEmptyCopy(copy) ? null : copy;
    },

    /**
     * Antes de borrar la cuenta (NUC-14): quien responde de una empresa paga primero los turnos que ya
     * se han hecho, mientras pueda. Si no, se los dejaría a quien la herede, o a nadie.
     */
    async assertSettled(accountId: string): Promise<void> {
      if (await owedWages(accountId)) throw new LumenError('SHIFTS_UNPAID');
    },

    /** Lo que deben por turnos ya hechos las empresas de las que responde. */
    owedWages,

    /** Baja de la cuenta (NUC-14): fuera perfil, candidaturas, alertas, denuncias y membresías. */
    async purgeAccount(accountId: string): Promise<void> {
      // Los contratos por firmar se dejan sin efecto antes de borrar las candidaturas.
      await contracts.purge(accountId);
      await applications.purge(accountId);
      await alerts.purge(accountId);
      await letters.purge(accountId);
      await moderation.purge(accountId);
      await closure.purge(accountId);
      await profiles.purge(accountId);
    },
  };
}

export type Trabajo = ReturnType<typeof createTrabajo>;
