import {
  APPLICATION_NEXT,
  LumenError,
  type Applicant,
  type Application,
  type ApplicationCreate,
  type ApplicationStatus,
  type ApplicationStatusUpdate,
  type ContractSide,
  type JobQuestion,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import { unsigned, type CompanyService } from './companies';
import type { TrabajoContext, TrabajoDb } from './context';
import type { JobService } from './jobs';
import type { ProfileService } from './profiles';
import type { RatingService } from './ratings';
import { applications, contracts } from './schema';

type ApplicationRow = typeof applications.$inferSelect;

const APPLICATIONS_SHOWN = 100;
/** Candidatos de una oferta en pantalla: los descartados van al final y son los que se cortan. */
const APPLICANTS_SHOWN = 300;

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

/** Estados en los que la empresa puede escribir a la persona (TRA-14). */
const CHAT_STATUSES: ApplicationStatus[] = ['en-proceso', 'finalista'];

/** Una candidatura que ha cambiado de estado, sin nada de la oferta. */
export type MovedApplication = Pick<
  typeof applications.$inferSelect,
  'id' | 'jobId' | 'status' | 'updatedAt'
>;

/** Candidaturas: inscribirse con el perfil, seguir su estado y gestionarlas (TRA-10, 12, 15). */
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

  async list(candidateId: string): Promise<Application[]> {
    const rows = await this.ctx.db
      .select()
      .from(applications)
      .where(eq(applications.candidateId, candidateId))
      .orderBy(desc(applications.id))
      .limit(APPLICATIONS_SHOWN);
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
    if (!this.jobs.isOpen(job)) throw new LumenError('JOB_CLOSED');
    // Quien gestiona la empresa no se inscribe en sus propias ofertas.
    if (await this.companies.isMember(candidateId, job.companyId))
      throw new LumenError('FORBIDDEN');
    if (!(await this.profiles.get(candidateId))) throw new LumenError('PROFILE_REQUIRED');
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

  /**
   * Retirar la candidatura la borra: la empresa deja de ver el perfil, y el contrato que estuviera
   * por firmar queda rechazado.
   */
  async withdraw(candidateId: string, id: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const [own] = await tx
        .select({ id: applications.id })
        .from(applications)
        .where(and(eq(applications.id, id), eq(applications.candidateId, candidateId)))
        .for('update');
      // La de otra persona no existe para quien pregunta.
      if (!own) throw new LumenError('NOT_FOUND');
      await this.dropContract(tx, id, 'trabajador');
      await tx.delete(applications).where(eq(applications.id, id));
    });
  }

  /**
   * Deja sin efecto el contrato por firmar de una candidatura que se acaba. Con el contrato ya
   * firmado no es una candidatura sino una contratación: ni se retira ni se descarta.
   */
  private async dropContract(
    tx: TrabajoDb,
    applicationId: string,
    by: ContractSide,
  ): Promise<void> {
    await tx
      .update(contracts)
      .set({ cancelledAt: this.ctx.clock.now(), cancelledBy: by })
      .where(and(eq(contracts.applicationId, applicationId), unsigned));
    const [signed] = await tx
      .select({ id: contracts.id })
      .from(contracts)
      .where(and(eq(contracts.applicationId, applicationId), isNull(contracts.cancelledAt)));
    if (signed) throw new LumenError('CONFLICT');
  }

  /** Candidatos de una oferta, para quien gestiona la empresa. Abrirla marca las nuevas como vistas. */
  async applicants(actorId: string, jobId: string): Promise<Applicant[]> {
    const job = await this.jobs.row(jobId);
    await this.companies.assertManager(actorId, job.companyId);
    const rows = await this.ctx.db
      .select()
      .from(applications)
      .where(eq(applications.jobId, jobId))
      .orderBy(sql`${applications.status} = 'descartada'`, desc(applications.id))
      .limit(APPLICANTS_SHOWN);
    // De una vez y solo las que siguen nuevas: otra persona del equipo puede haberlas movido ya.
    await this.ctx.db
      .update(applications)
      .set({ status: 'vista', updatedAt: this.ctx.clock.now() })
      .where(and(eq(applications.jobId, jobId), eq(applications.status, 'enviada')));
    const candidateIds = rows.map((row) => row.candidateId);
    const [profiles, stars, contracted, hired] = await Promise.all([
      this.profiles.byAccount(candidateIds),
      this.ratings.ofWorkers(candidateIds),
      this.ratings.contracted(rows.map((row) => row.id)),
      this.ratings.hired(rows.map((row) => row.id)),
    ]);
    const unreachable = await this.unreachable(actorId, rows);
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
        chatWith:
          CHAT_STATUSES.includes(row.status) && !unreachable.has(row.candidateId)
            ? row.candidateId
            : null,
        contracted: contracted.has(row.id),
        ...(hired.has(row.id) ? { hired: true as const } : {}),
      };
    });
  }

  /** Candidatos a los que se podría escribir pero hay bloqueo con quien mira (SEG-43). */
  private async unreachable(actorId: string, rows: ApplicationRow[]): Promise<Set<string>> {
    const chosen = rows.filter((row) => CHAT_STATUSES.includes(row.status));
    const blocked = await Promise.all(
      chosen.map((row) => this.ctx.identity.isBlockedBetween(actorId, row.candidateId)),
    );
    return new Set(chosen.filter((_, i) => blocked[i]).map((row) => row.candidateId));
  }

  /** La empresa mueve la candidatura de estado (TRA-12) y queda en su registro (EMP-08). */
  async setStatus(
    actorId: string,
    id: string,
    status: ApplicationStatusUpdate['status'],
  ): Promise<void> {
    const [row] = await this.ctx.db.select().from(applications).where(eq(applications.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    const job = await this.jobs.row(row.jobId);
    await this.companies.assertManager(actorId, job.companyId);
    // Quien entró en el equipo después de inscribirse no decide sobre su propia candidatura.
    if (row.candidateId === actorId) throw new LumenError('FORBIDDEN');
    if (row.status === status) return;
    if (!APPLICATION_NEXT[row.status].includes(status)) throw new LumenError('CONFLICT');
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const moved = await tx
        .update(applications)
        .set({ status, updatedAt: now, respondedAt: row.respondedAt ?? now })
        // Solo desde el estado que se ha leído: si otra persona la ha movido antes, no se pisa.
        .where(and(eq(applications.id, id), eq(applications.status, row.status)))
        .returning({ id: applications.id });
      if (!moved.length) throw new LumenError('CONFLICT');
      if (status === 'descartada') await this.dropContract(tx, id, 'empresa');
      await this.companies.log(job.companyId, actorId, 'candidatura-actualizada', job.title, {
        db: tx,
      });
    });
    if (!row.respondedAt) await this.companies.refreshResponseTime(job.companyId);
  }

  /** Todas las candidaturas de una persona, con lo que escribió en ellas: para su copia de datos. */
  async exported(candidateId: string) {
    const rows = await this.ctx.db
      .select()
      .from(applications)
      .where(eq(applications.candidateId, candidateId))
      .orderBy(desc(applications.id));
    const offers = await this.jobs.rowsOf(rows.map((row) => row.jobId));
    const owners = await this.companies.rows([...new Set(offers.map((job) => job.companyId))]);
    return rows.map((row, i) => {
      const job = offers[i]!;
      return {
        job: job.title,
        company: owners.get(job.companyId)!.name,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        coverLetter: row.coverLetter,
        answers: row.answers.map((entry) => ({
          question: job.questions.find((question) => question.id === entry.questionId)?.text ?? '',
          answer: entry.answer,
        })),
      };
    });
  }

  async purge(candidateId: string): Promise<void> {
    await this.ctx.db.delete(applications).where(eq(applications.candidateId, candidateId));
  }
}
