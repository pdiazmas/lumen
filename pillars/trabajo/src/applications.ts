import {
  APPLICANT_GROUPS,
  APPLICATION_NEXT,
  type ApplicantGroup,
  type ApplicantQuery,
  LumenError,
  type Applicant,
  type ApplicantList,
  type Application,
  type SentApplication,
  type ApplicationCreate,
  type ApplicationList,
  type ApplicationStatus,
  type ApplicationStatusUpdate,
  type JobQuestion,
  type WorkProfile,
  workDay,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  between,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  ne,
  notExists,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { CompanyService } from './companies';
import { atomically, type TrabajoContext, type TrabajoDb } from './context';
import { signed, unsigned } from './contract-state';
import type { JobRow, JobService } from './jobs';
import { notPast, staleAt } from './open-jobs';
import type { ProfileService } from './profiles';
import { following, inOrder, pageOf, rankOf, type Ranking } from './ranked';
import type { RatingService } from './ratings';
import { applications, contracts, jobs } from './schema';

type ApplicationRow = typeof applications.$inferSelect;

const PAGE = 100;
/** Sin decidir: la persona sigue esperando. */
const UNDECIDED: ApplicationStatus[] = ['enviada', 'vista', 'en-proceso'];

/**
 * Lo que avanza, delante; detrás, lo de un turno que ya pasó, lo que acabó en contrato y lo
 * descartado. Abrir una nueva no la cambia de sitio.
 */
const order = (now: Date): Ranking => ({
  rank: rankOf(sql`case
  when ${applications.status} = 'descartada' then 5
  when ${applications.status} = 'finalista' and exists (select 1 from ${contracts} where ${contracts.applicationId} = ${applications.id} and ${signed}) then 4
  when exists (select 1 from ${jobs} where ${jobs.id} = ${applications.jobId} and ${jobs.shiftDay} < ${workDay(now)} and not ${notPast(now)}) then 3
  when ${applications.status} = 'finalista' then 0
  when ${applications.status} = 'en-proceso' then 1
  else 2 end`),
  id: applications.id,
});

/** Comprueba que cada pregunta de la oferta tiene respuesta y que las de opciones eligen una. */
function assertAnswered(questions: JobQuestion[], answers: ApplicationCreate['answers']): void {
  const given = new Map(answers.map((entry) => [entry.questionId, entry.answer]));
  const complete =
    given.size === questions.length &&
    // Contestar dos veces a la misma colaría una respuesta que no es de las opciones.
    answers.length === questions.length &&
    questions.every((question) => {
      const answer = given.get(question.id);
      return answer !== undefined && (!question.options || question.options.includes(answer));
    });
  if (!complete) throw new LumenError('VALIDATION_FAILED');
}

/** La app no admite un titular vacío. */
const UNSAID = '–';

/**
 * Lo justo para saber quién era una candidatura descartada, como estaba ese día. La primera app exige
 * provincia y disponibilidad: van las de la oferta y la que nada dice.
 */
const justName = (seen: { name: string; headline: string }, job: JobRow): WorkProfile => ({
  name: seen.name,
  headline: seen.headline,
  province: job.province,
  availability: 'no-disponible',
  about: '',
  experience: [],
  education: [],
  skills: [],
  languages: [],
  openToWork: false,
});

/** Para la empresa, una candidatura recién enviada y una que ya abrió están en el mismo punto. */
const STATUSES: Record<ApplicantGroup, ApplicationStatus[]> = {
  vista: ['enviada', 'vista'],
  'en-proceso': ['en-proceso'],
  finalista: ['finalista'],
  contratada: ['finalista'],
  descartada: ['descartada'],
};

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
    const ids = rows.map((row) => row.id);
    const [cards, hired, contracted] = await Promise.all([
      this.jobs
        .rowsOf(rows.map((row) => row.jobId))
        .then((jobs) => this.jobs.cards(viewerId, jobs)),
      this.ratings.hired(ids),
      this.ratings.contracted(ids, workDay(this.ctx.clock.now())),
    ]);
    return rows.map((row, index) => ({
      id: row.id,
      job: cards[index]!,
      status: row.status,
      hired: hired.has(row.id),
      ...(contracted.has(row.id) && !hired.has(row.id) ? { toSign: true as const } : {}),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async list(candidateId: string, after?: string, size = PAGE): Promise<ApplicationList> {
    const { rows, next } = await this.page(eq(applications.candidateId, candidateId), after, size);
    return { applications: await this.views(candidateId, rows), ...(next ? { next } : {}) };
  }

  /** Una página de candidaturas sin las retiradas. */
  private inGroup(group: ApplicantGroup): SQL {
    const ofStatus = inArray(applications.status, STATUSES[group]);
    if (group !== 'finalista' && group !== 'contratada') return ofStatus;
    const theirs = this.ctx.db
      .select({ id: contracts.applicationId })
      .from(contracts)
      .where(and(eq(contracts.applicationId, applications.id), signed));
    return and(ofStatus, group === 'contratada' ? exists(theirs) : notExists(theirs))!;
  }

  private async page(where: SQL, after?: string, size = PAGE) {
    const ranking = order(this.ctx.clock.now());
    const rows = await this.ctx.db
      .select({ rank: ranking.rank, row: applications })
      .from(applications)
      .where(and(where, isNull(applications.withdrawnAt), following(ranking, after)))
      .orderBy(...inOrder(ranking))
      .limit(size + 1);
    return pageOf(rows, size);
  }

  /**
   * Las candidaturas propias que han cambiado de estado desde una fecha, sin oferta ni empresa:
   * lo justo para el centro de avisos, que lo pide a menudo (EST-61). De una finalista con contrato
   * enviado o firmado ya avisa el contrato.
   */
  /** Las que se quedaron sin respuesta porque la empresa cerró la oferta. */
  closedSince(
    candidateId: string,
    since: Date,
  ): Promise<{ id: string; jobId: string; at: Date | null }[]> {
    const now = this.ctx.clock.now();
    return this.ctx.db
      .select({
        id: applications.id,
        jobId: jobs.id,
        at: sql`coalesce(${jobs.closedAt}, ${staleAt})`.mapWith(jobs.closedAt),
      })
      .from(applications)
      .innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(
        and(
          eq(applications.candidateId, candidateId),
          inArray(applications.status, UNDECIDED),
          isNull(applications.withdrawnAt),
          or(
            // Las que ya habían pasado se cierran solas a ojos de todos: no es noticia.
            and(gte(jobs.closedAt, since), notPast(now)),
            // Nadie la renovó: para quien espera es lo mismo que si la hubieran cerrado.
            and(
              isNull(jobs.closedAt),
              isNull(jobs.hiddenAt),
              isNull(jobs.shiftDay),
              between(staleAt, since.toISOString(), now.toISOString()),
            ),
          ),
        ),
      )
      .orderBy(desc(applications.id))
      .limit(PAGE);
  }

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
          or(
            ne(applications.status, 'finalista'),
            notInArray(
              applications.id,
              this.ctx.db
                .select({ id: contracts.applicationId })
                .from(contracts)
                .where(and(eq(contracts.workerId, candidateId), isNull(contracts.cancelledAt))),
            ),
          ),
        ),
      )
      .orderBy(desc(applications.id))
      .limit(PAGE);
  }

  /**
   * Candidatura rápida (TRA-10): va con el perfil profesional, así que hace falta tenerlo.
   * Inscribirse dos veces en la misma oferta devuelve la candidatura que ya había.
   */
  async apply(candidateId: string, jobId: string, input: ApplicationCreate): Promise<Application> {
    await this.companies.assertFree(candidateId);
    const job = await this.jobs.row(jobId);
    if (await this.jobs.isUnattended(candidateId, job.companyId)) {
      throw new LumenError('JOB_CLOSED');
    }
    // Quien gestiona la empresa no se inscribe en sus propias ofertas.
    if (await this.companies.isMember(candidateId, job.companyId))
      throw new LumenError('FORBIDDEN');
    if (!(await this.profiles.get(candidateId))) throw new LumenError('PROFILE_REQUIRED');
    const now = this.ctx.clock.now();
    const row = await atomically(this.ctx, async (tx) => {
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
        // Reenviarla corregida cuenta mientras la empresa no la haya abierto (se perdió la respuesta).
        .onConflictDoUpdate({
          target: [applications.jobId, applications.candidateId],
          set: { ...input, updatedAt: now },
          setWhere: eq(applications.status, 'enviada'),
        });
      const [own] = await tx
        .select()
        .from(applications)
        .where(and(eq(applications.jobId, jobId), eq(applications.candidateId, candidateId)));
      return own!;
    });
    // La empresa ya la descartó y la persona la retiró: volver a mandarla no llegaría a nadie.
    if (row.withdrawnAt) throw new LumenError('CONFLICT');
    // También al inscribirse: lo que nadie contesta tiene que ir contando.
    await this.companies.refreshResponseTime(job.companyId);
    const [view] = await this.views(candidateId, [row]);
    return view!;
  }

  /** La carta y las respuestas de una candidatura propia, como se enviaron. */
  async sent(candidateId: string, id: string): Promise<SentApplication> {
    const [own] = await this.ctx.db
      .select({
        coverLetter: applications.coverLetter,
        answers: applications.answers,
        questions: jobs.questions,
      })
      .from(applications)
      .innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(
        and(
          eq(applications.id, id),
          eq(applications.candidateId, candidateId),
          isNull(applications.withdrawnAt),
        ),
      );
    if (!own) throw new LumenError('NOT_FOUND');
    const texts = new Map(own.questions.map((question) => [question.id, question.text]));
    return {
      coverLetter: own.coverLetter,
      answers: own.answers.flatMap(({ questionId, answer }) => {
        const question = texts.get(questionId);
        return question ? [{ question, answer }] : [];
      }),
    };
  }

  /**
   * Retirar la candidatura la borra: la empresa deja de ver el perfil, y el contrato que estuviera
   * por firmar queda rechazado. De una descartada queda solo que lo fue.
   */
  async withdraw(candidateId: string, id: string): Promise<void> {
    await atomically(this.ctx, async (tx) => {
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
            .set({
              coverLetter: '',
              answers: [],
              discardedAs: null,
              withdrawnAt: this.ctx.clock.now(),
            })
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
        // Se ha retirado sin firmar nada: ni su nombre ni lo que le escribieron tienen por qué quedar.
        ...(actorId ? {} : { workerName: '', terms: '' }),
      })
      .where(and(eq(contracts.applicationId, applicationId), unsigned))
      .returning({ companyId: contracts.companyId, jobTitle: contracts.jobTitle });
    for (const { companyId, jobTitle } of dropped) {
      const action = actorId ? 'contrato-anulado' : 'contrato-rechazado';
      await this.companies.records.add(companyId, actorId, action, jobTitle, { db: tx });
    }
    const [signed] = await tx
      .select({ id: contracts.id })
      .from(contracts)
      .where(and(eq(contracts.applicationId, applicationId), isNull(contracts.cancelledAt)));
    if (signed) throw new LumenError('CONFLICT');
  }

  /** Candidatos de una oferta, para quien gestiona la empresa. Abrirla marca las nuevas como vistas. */
  async applicants(
    actorId: string,
    jobId: string,
    { after, status }: ApplicantQuery = {},
  ): Promise<ApplicantList> {
    const job = await this.jobs.row(jobId);
    await this.companies.assertRecruiter(actorId, job.companyId);
    const ofJob = eq(applications.jobId, jobId);
    const { rows, next } = await this.page(and(ofJob, status && this.inGroup(status))!, after);
    // Solo las que se enseñan y siguen nuevas: otra persona del equipo puede haberlas movido ya.
    const fresh = rows.filter((row) => row.status === 'enviada').map((row) => row.id);
    if (fresh.length)
      await this.ctx.db
        .update(applications)
        .set({ status: 'vista', updatedAt: this.ctx.clock.now() })
        .where(and(inArray(applications.id, fresh), eq(applications.status, 'enviada')));
    const candidateIds = rows.map((row) => row.candidateId);
    const today = workDay(this.ctx.clock.now());
    const [profiles, stars, contracted, hired, worked, totals] = await Promise.all([
      this.profiles.byAccount(candidateIds),
      this.ratings.ofWorkers(candidateIds),
      this.ratings.contracted(
        rows.map((row) => row.id),
        today,
      ),
      this.ratings.hired(rows.map((row) => row.id)),
      this.ratings.workedAt(job.companyId, candidateIds, today),
      this.totals(ofJob),
    ]);
    const [unreachable, restricted] = await Promise.all([
      this.unreachable(actorId, rows),
      this.ctx.identity.restrictedAmong(candidateIds),
    ]);
    const questionText = new Map(job.questions.map((question) => [question.id, question.text]));
    const applicants = rows.flatMap((row): Applicant[] => {
      const profile = profiles.get(row.candidateId);
      // Sin perfil (cuenta dada de baja a medias) no hay nada que enseñar.
      if (!profile) return [];
      const discarded = row.status === 'descartada';
      // Con una medida nadie ve su perfil, y la empresa tampoco: queda de quién era la candidatura.
      const away = !discarded && restricted.has(row.candidateId);
      const hidden = discarded || away;
      return [
        {
          id: row.id,
          status: row.status === 'enviada' ? 'vista' : row.status,
          createdAt: row.createdAt.toISOString(),
          // A quien ya se dijo que no se le deja de mirar: ni lo que mandó ni lo que cambie después.
          profile: hidden
            ? justName(
                {
                  ...(discarded && row.discardedAs ? row.discardedAs : profile),
                  // El titular puede llevar lo que motivó la medida.
                  ...(restricted.has(row.candidateId) ? { headline: UNSAID } : {}),
                },
                job,
              )
            : profile,
          ...(away ? { away: true as const } : {}),
          coverLetter: hidden ? '' : row.coverLetter,
          answers: hidden
            ? []
            : row.answers.map((entry) => ({
                question: questionText.get(entry.questionId) ?? '',
                answer: entry.answer,
              })),
          rating: hidden ? null : (stars.get(row.candidateId) ?? null),
          chatWith:
            CHAT_STATUSES.includes(row.status) && !unreachable.has(row.candidateId)
              ? row.candidateId
              : null,
          contracted: contracted.has(row.id),
          ...(hired.has(row.id) ? { hired: true as const } : {}),
          ...(worked.has(row.candidateId) && !hidden
            ? { workedBefore: worked.get(row.candidateId)! }
            : {}),
          ...(row.candidateId === actorId ? { own: true as const } : {}),
        },
      ];
    });
    return { applicants, totals, ...(next ? { next } : {}) };
  }

  /** Cuántas candidaturas tiene la oferta en cada grupo. */
  private async totals(ofJob: SQL): Promise<Record<ApplicantGroup, number>> {
    const counts = await Promise.all(
      APPLICANT_GROUPS.map((group) =>
        this.ctx.db.$count(
          applications,
          and(ofJob, isNull(applications.withdrawnAt), this.inGroup(group)),
        ),
      ),
    );
    return Object.fromEntries(APPLICANT_GROUPS.map((group, i) => [group, counts[i]!])) as Record<
      ApplicantGroup,
      number
    >;
  }

  /** Candidatos elegidos a los que no se puede escribir: hay bloqueo (SEG-43) o una medida de LUMEN. */
  private async unreachable(actorId: string, rows: ApplicationRow[]): Promise<Set<string>> {
    const chosen = rows
      .filter((row) => CHAT_STATUSES.includes(row.status))
      .map((row) => row.candidateId);
    const [active, blocked] = await Promise.all([
      this.ctx.identity.activeAmong(chosen),
      this.ctx.identity.blockedAmong(actorId, chosen),
    ]);
    return new Set(chosen.filter((id) => blocked.has(id) || !active.has(id)));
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
    await this.companies.assertRecruiter(actorId, job.companyId);
    // Quien entró en el equipo después de inscribirse no decide sobre su propia candidatura.
    if (row.candidateId === actorId) throw new LumenError('FORBIDDEN');
    if (row.status === status) return;
    if (!APPLICATION_NEXT[row.status].includes(status)) throw new LumenError('CONFLICT');
    // A quien tiene una medida solo se le puede decir que no.
    if (
      status !== 'descartada' &&
      (await this.ctx.identity.restrictedAmong([row.candidateId])).size
    ) {
      throw new LumenError('CONFLICT');
    }
    const now = this.ctx.clock.now();
    const profile = status === 'descartada' ? await this.profiles.get(row.candidateId) : null;
    const discardedAs = profile && { name: profile.name, headline: profile.headline };
    await atomically(this.ctx, async (tx) => {
      const moved = await tx
        .update(applications)
        .set({ status, updatedAt: now, respondedAt: row.respondedAt ?? now, discardedAs })
        // Solo desde el estado que se ha leído: si otra persona la ha movido antes, no se pisa.
        .where(and(eq(applications.id, id), eq(applications.status, row.status)))
        .returning({ id: applications.id });
      if (!moved.length) throw new LumenError('CONFLICT');
      // Con un contrato en pie, la candidatura no da marcha atrás.
      if (status === 'en-proceso' && (await this.hasContract(tx, id))) {
        throw new LumenError('CONFLICT');
      }
      if (status === 'descartada') await this.dropContract(tx, id, actorId);
      await this.companies.records.add(
        job.companyId,
        actorId,
        status === 'vista' ? 'candidatura-actualizada' : `candidatura-${status}`,
        job.title,
        {
          db: tx,
        },
      );
    });
    if (!row.respondedAt) await this.companies.refreshResponseTime(job.companyId, true);
  }

  private async hasContract(tx: TrabajoDb, applicationId: string): Promise<boolean> {
    const live = and(eq(contracts.applicationId, applicationId), isNull(contracts.cancelledAt));
    return (await tx.$count(contracts, live)) > 0;
  }

  async purge(candidateId: string): Promise<void> {
    await this.ctx.db.delete(applications).where(eq(applications.candidateId, candidateId));
  }
}
