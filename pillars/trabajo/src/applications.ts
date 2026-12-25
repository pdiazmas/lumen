import {
  LumenError,
  type Applicant,
  type Application,
  type ApplicationCreate,
  type ApplicationStatus,
  type JobQuestion,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gte, ne } from 'drizzle-orm';

import type { CompanyService } from './companies';
import type { TrabajoContext } from './context';
import type { JobService } from './jobs';
import type { ProfileService } from './profiles';
import type { RatingService } from './ratings';
import { applications } from './schema';

type ApplicationRow = typeof applications.$inferSelect;

const HOUR_MS = 3_600_000;
const APPLICATIONS_SHOWN = 100;
/** Estados finales: desde ellos la empresa ya no mueve la candidatura. */
const FINAL: ApplicationStatus[] = ['descartada'];

/** Comprueba que cada pregunta de la oferta tiene respuesta y que las de opciones eligen una. */
function assertAnswered(questions: JobQuestion[], answers: ApplicationCreate['answers']): void {
  const given = new Map(answers.map((entry) => [entry.questionId, entry.answer]));
  const complete =
    given.size === questions.length &&
    questions.every((question) => {
      const answer = given.get(question.id);
      return answer !== undefined && (!question.options || question.options.includes(answer));
    });
  if (!complete) throw new LumenError('VALIDATION_FAILED');
}

/** Candidaturas: inscribirse con el perfil, seguir su estado y gestionarlas (TRA-10, 12, 15). */
/** Estados en los que la empresa puede escribir a la persona (TRA-14). */
const CHAT_STATUSES: ApplicationStatus[] = ['en-proceso', 'finalista'];

/** Una candidatura que ha cambiado de estado, sin nada de la oferta. */
export type MovedApplication = Pick<
  typeof applications.$inferSelect,
  'id' | 'jobId' | 'status' | 'updatedAt'
>;

export class ApplicationService {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly jobs: JobService,
    private readonly companies: CompanyService,
    private readonly profiles: ProfileService,
    private readonly ratings: RatingService,
  ) {}

  private async views(viewerId: string, rows: ApplicationRow[]): Promise<Application[]> {
    const [cards, hired] = await Promise.all([
      this.jobs
        .rowsOf(rows.map((row) => row.jobId))
        .then((jobs) => this.jobs.cards(viewerId, jobs)),
      this.ratings.hired(rows.map((row) => row.id)),
    ]);
    return rows.map((row, index) => ({
      id: row.id,
      job: cards[index]!,
      status: row.status,
      hired: hired.has(row.id),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async list(candidateId: string, limit = APPLICATIONS_SHOWN): Promise<Application[]> {
    const rows = await this.ctx.db
      .select()
      .from(applications)
      .where(eq(applications.candidateId, candidateId))
      .orderBy(desc(applications.id))
      .limit(limit);
    return this.views(candidateId, rows);
  }

  /**
   * Las candidaturas propias que han cambiado de estado desde una fecha, sin oferta ni empresa:
   * lo justo para el centro de avisos, que lo pide a menudo (EST-61).
   */
  movedSince(candidateId: string, since: Date): Promise<MovedApplication[]> {
    return this.ctx.db
      .select({
        id: applications.id,
        jobId: applications.jobId,
        status: applications.status,
        updatedAt: applications.updatedAt,
      })
      .from(applications)
      .where(
        and(
          eq(applications.candidateId, candidateId),
          ne(applications.status, 'enviada'),
          gte(applications.updatedAt, since),
        ),
      )
      .orderBy(desc(applications.id))
      .limit(APPLICATIONS_SHOWN);
  }

  /**
   * Candidatura rápida (TRA-10): va con el perfil profesional, así que hace falta tenerlo.
   * Inscribirse dos veces en la misma oferta devuelve la candidatura que ya había.
   */
  async apply(candidateId: string, jobId: string, input: ApplicationCreate): Promise<Application> {
    const job = await this.jobs.row(jobId);
    if (job.closedAt || job.hiddenAt || (await this.jobs.isUnattended(candidateId, job.companyId)))
      throw new LumenError('CONFLICT');
    // Quien gestiona la empresa no se inscribe en sus propias ofertas.
    if (await this.companies.isMember(candidateId, job.companyId))
      throw new LumenError('FORBIDDEN');
    if (!(await this.profiles.get(candidateId))) throw new LumenError('CONFLICT');
    assertAnswered(job.questions, input.answers);
    const now = this.ctx.clock.now();
    await this.ctx.db
      .insert(applications)
      .values({
        id: uuidv7(),
        jobId,
        candidateId,
        status: 'enviada',
        ...input,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    const [row] = await this.ctx.db
      .select()
      .from(applications)
      .where(and(eq(applications.jobId, jobId), eq(applications.candidateId, candidateId)));
    const [view] = await this.views(candidateId, [row!]);
    return view!;
  }

  /** Retirar la candidatura la borra: la empresa deja de ver el perfil. */
  async withdraw(candidateId: string, id: string): Promise<void> {
    // Con el contrato firmado ya no es una candidatura: no se retira.
    if ((await this.ratings.hired([id])).has(id)) throw new LumenError('CONFLICT');
    const gone = await this.ctx.db
      .delete(applications)
      .where(and(eq(applications.id, id), eq(applications.candidateId, candidateId)))
      .returning({ id: applications.id });
    // La de otra persona no existe para quien pregunta.
    if (!gone.length) throw new LumenError('NOT_FOUND');
  }

  /** Candidatos de una oferta, para quien gestiona la empresa. Abrirla marca las nuevas como vistas. */
  async applicants(actorId: string, jobId: string): Promise<Applicant[]> {
    const job = await this.jobs.row(jobId);
    await this.companies.assertManager(actorId, job.companyId);
    const rows = await this.ctx.db
      .select()
      .from(applications)
      .where(eq(applications.jobId, jobId))
      .orderBy(desc(applications.id))
      .limit(APPLICATIONS_SHOWN);
    const fresh = rows.filter((row) => row.status === 'enviada');
    await Promise.all(fresh.map((row) => this.move(job.companyId, row, 'vista')));
    const candidateIds = rows.map((row) => row.candidateId);
    const [profiles, stars, contracted] = await Promise.all([
      this.profiles.byAccount(candidateIds),
      this.ratings.ofWorkers(candidateIds),
      this.ratings.contracted(rows.map((row) => row.id)),
    ]);
    const questionText = new Map(job.questions.map((question) => [question.id, question.text]));
    return rows.flatMap((row) => {
      const profile = profiles.get(row.candidateId);
      // Sin perfil (cuenta dada de baja a medias) no hay nada que enseñar.
      if (!profile) return [];
      return {
        id: row.id,
        status: row.status === 'enviada' ? 'vista' : row.status,
        createdAt: row.createdAt.toISOString(),
        profile,
        coverLetter: row.coverLetter,
        answers: row.answers.map((entry) => ({
          question: questionText.get(entry.questionId) ?? '',
          answer: entry.answer,
        })),
        rating: stars.get(row.candidateId) ?? null,
        chatWith: CHAT_STATUSES.includes(row.status) ? row.candidateId : null,
        contracted: contracted.has(row.id),
      };
    });
  }

  private async move(companyId: string, row: ApplicationRow, status: ApplicationStatus) {
    const now = this.ctx.clock.now();
    await this.ctx.db
      .update(applications)
      .set({ status, updatedAt: now })
      .where(eq(applications.id, row.id));
    if (row.status === 'enviada') {
      const hours = Math.max(1, Math.round((now.getTime() - row.createdAt.getTime()) / HOUR_MS));
      await this.companies.recordResponse(companyId, hours);
    }
  }

  /** La empresa mueve la candidatura de estado (TRA-12) y queda en su registro (EMP-08). */
  async setStatus(actorId: string, id: string, status: ApplicationStatus): Promise<void> {
    const [row] = await this.ctx.db.select().from(applications).where(eq(applications.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    const job = await this.jobs.row(row.jobId);
    await this.companies.assertManager(actorId, job.companyId);
    if (FINAL.includes(row.status)) throw new LumenError('CONFLICT');
    if (row.status === status) return;
    await this.move(job.companyId, row, status);
    await this.companies.log(job.companyId, actorId, 'candidatura-actualizada', job.title);
  }

  async purge(candidateId: string): Promise<void> {
    await this.ctx.db.delete(applications).where(eq(applications.candidateId, candidateId));
  }
}
