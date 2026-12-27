import {
  APPLICATION_NEXT,
  LumenError,
  type Applicant,
  type Application,
  type ApplicationCreate,
  type ApplicationStatus,
  type ApplicationStatusUpdate,
  type JobQuestion,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { unsigned, type CompanyService } from './companies';
import type { TrabajoContext, TrabajoDb } from './context';
import type { JobService } from './jobs';
import { workDay } from './localtime';
import type { ProfileService } from './profiles';
import type { RatingService } from './ratings';
import { applications, contracts, jobs } from './schema';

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

  async list(candidateId: string, limit = APPLICATIONS_SHOWN): Promise<Application[]> {
    const rows = await this.ctx.db
      .select()
      .from(applications)
      .where(and(eq(applications.candidateId, candidateId), isNull(applications.withdrawnAt)))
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
          isNull(applications.withdrawnAt),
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
    if (await this.jobs.isUnattended(candidateId, job.companyId)) {
      throw new LumenError('JOB_CLOSED');
    }
    // Quien gestiona la empresa no se inscribe en sus propias ofertas.
    if (await this.companies.isMember(candidateId, job.companyId))
      throw new LumenError('FORBIDDEN');
    if (!(await this.profiles.get(candidateId))) throw new LumenError('PROFILE_REQUIRED');
    const now = this.ctx.clock.now();
    const row = await this.ctx.db.transaction(async (tx) => {
      // Mientras se inscribe, la empresa no la cierra ni le cambia el sueldo o las preguntas.
      const [current] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('share');
      if (!this.jobs.isOpen(current!)) throw new LumenError('JOB_CLOSED');
      assertAnswered(current!.questions, input.answers);
      await tx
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
      const [own] = await tx
        .select()
        .from(applications)
        .where(and(eq(applications.jobId, jobId), eq(applications.candidateId, candidateId)));
      return own!;
    });
    // La empresa ya la descartó y la persona la retiró: volver a mandarla no llegaría a nadie.
    if (row.withdrawnAt) throw new LumenError('CONFLICT');
    const [view] = await this.views(candidateId, [row]);
    return view!;
  }

  /**
   * Retirar la candidatura la borra: la empresa deja de ver el perfil, y el contrato que estuviera
   * por firmar queda rechazado. De una descartada queda solo que lo fue.
   */
  async withdraw(candidateId: string, id: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const [own] = await tx
        .select()
        .from(applications)
        .where(
          and(
            eq(applications.id, id),
            eq(applications.candidateId, candidateId),
            isNull(applications.withdrawnAt),
          ),
        )
        .for('update');
      // La de otra persona no existe para quien pregunta.
      if (!own) throw new LumenError('NOT_FOUND');
      await this.dropContract(tx, id, null);
      await (own.status === 'descartada'
        ? tx
            .update(applications)
            .set({ coverLetter: '', answers: [], withdrawnAt: this.ctx.clock.now() })
            .where(eq(applications.id, id))
        : tx.delete(applications).where(eq(applications.id, id)));
    });
  }

  /**
   * Deja sin efecto el contrato por firmar de una candidatura que se acaba. Con el contrato ya
   * firmado no es una candidatura sino una contratación: ni se retira ni se descarta.
   */
  private async dropContract(
    tx: TrabajoDb,
    applicationId: string,
    /** Quien descarta, de la empresa; sin nadie, la persona ha retirado su candidatura. */
    actorId: string | null,
  ): Promise<void> {
    const dropped = await tx
      .update(contracts)
      .set({
        cancelledAt: this.ctx.clock.now(),
        cancelledBy: actorId ? 'empresa' : 'trabajador',
      })
      .where(and(eq(contracts.applicationId, applicationId), unsigned))
      .returning({ companyId: contracts.companyId, jobTitle: contracts.jobTitle });
    for (const { companyId, jobTitle } of dropped) {
      const action = actorId ? 'contrato-anulado' : 'contrato-rechazado';
      await this.companies.log(companyId, actorId, action, jobTitle, { db: tx });
    }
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
      .where(and(eq(applications.jobId, jobId), isNull(applications.withdrawnAt)))
      // Las que nadie ha visto, delante: si no caben todas, salen al volver a abrir la lista.
      .orderBy(
        sql`case ${applications.status} when 'enviada' then 0 when 'descartada' then 2 else 1 end`,
        desc(applications.id),
      )
      .limit(APPLICANTS_SHOWN);
    // Solo las que se enseñan y siguen nuevas: otra persona del equipo puede haberlas movido ya.
    const fresh = rows.filter((row) => row.status === 'enviada').map((row) => row.id);
    if (fresh.length)
      await this.ctx.db
        .update(applications)
        .set({ status: 'vista', updatedAt: this.ctx.clock.now() })
        .where(and(inArray(applications.id, fresh), eq(applications.status, 'enviada')));
    const candidateIds = rows.map((row) => row.candidateId);
    const [profiles, stars, contracted, hired] = await Promise.all([
      this.profiles.byAccount(candidateIds),
      this.ratings.ofWorkers(candidateIds),
      this.ratings.contracted(
        rows.map((row) => row.id),
        workDay(this.ctx.clock.now()),
      ),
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
        ...(row.candidateId === actorId ? { own: true as const } : {}),
      };
    });
  }

  /** Candidatos elegidos a los que no se puede escribir: hay bloqueo (SEG-43) o una medida de LUMEN. */
  private async unreachable(actorId: string, rows: ApplicationRow[]): Promise<Set<string>> {
    const chosen = rows
      .filter((row) => CHAT_STATUSES.includes(row.status))
      .map((row) => row.candidateId);
    const [active, blocked] = await Promise.all([
      this.ctx.identity.activeAmong(chosen),
      Promise.all(chosen.map((id) => this.ctx.identity.isBlockedBetween(actorId, id))),
    ]);
    return new Set(chosen.filter((id, i) => blocked[i] || !active.has(id)));
  }

  /** La empresa mueve la candidatura de estado (TRA-12) y queda en su registro (EMP-08). */
  async setStatus(
    actorId: string,
    id: string,
    status: ApplicationStatusUpdate['status'],
  ): Promise<void> {
    const [row] = await this.ctx.db.select().from(applications).where(eq(applications.id, id));
    if (!row || row.withdrawnAt) throw new LumenError('NOT_FOUND');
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
      // Con un contrato en pie, la candidatura no da marcha atrás.
      if (status === 'en-proceso' && (await this.hasContract(tx, id))) {
        throw new LumenError('CONFLICT');
      }
      if (status === 'descartada') await this.dropContract(tx, id, actorId);
      await this.companies.log(job.companyId, actorId, 'candidatura-actualizada', job.title, {
        db: tx,
      });
    });
    if (!row.respondedAt) await this.companies.refreshResponseTime(job.companyId);
  }

  private async hasContract(tx: TrabajoDb, applicationId: string): Promise<boolean> {
    const live = and(eq(contracts.applicationId, applicationId), isNull(contracts.cancelledAt));
    return (await tx.$count(contracts, live)) > 0;
  }

  async purge(candidateId: string): Promise<void> {
    await this.ctx.db.delete(applications).where(eq(applications.candidateId, candidateId));
  }
}
