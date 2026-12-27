import { isDeepStrictEqual } from 'node:util';
import {
  FRESH_MAX,
  JOB_CHANGES,
  LumenError,
  START_MAX_DAYS,
  salaryFloorCents,
  type Company,
  type Job,
  type JobCard,
  type JobChange,
  type JobCreate,
  type JobList,
  type JobQuery,
  type JobQuestion,
  type JobSearch,
  type WorkProfile,
  workDay,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { containsWords, everyWord, plainContains } from '@lumen/search';
import {
  and,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { companyCard, type CompanyService } from './companies';
import { atomically, exclusively, type TrabajoContext, type TrabajoDb } from './context';
import { signed } from './contract-state';
import { asksForbidden, assertLegitimate } from './fraud';
import type { ProfileService } from './profiles';
import { following, inOrder, pageOf, rankOf } from './ranked';
import type { RatingService } from './ratings';
import { applications, companies, contracts, jobs, reports } from './schema';
import { clashes } from './shifts';

export type JobRow = typeof jobs.$inferSelect;

const JOBS_SHOWN = 60;
/** Cuántas tandas se leen como mucho para llenar una página. */
const ROUNDS_MAX = 10;
/** Dos envíos de la misma oferta en este tiempo son el mismo. */
const RETRY_MS = 60_000;
const RECOMMENDED_SHOWN = 10;
/** Ofertas abiertas a la vez por empresa. */
const OPEN_JOBS_PER_COMPANY = 20;
/** Pesos del encaje con el perfil (TRA-07): manda lo que sabes hacer. */
const SCORE = { skill: 3, category: 2, province: 2, remote: 1 } as const;

/** Ofertas en las que hoy alguien se puede inscribir: un turno que ya pasó no cuenta. */
export const openOn = (today: string): SQL =>
  and(
    isNull(jobs.closedAt),
    isNull(jobs.hiddenAt),
    or(isNull(jobs.shiftDay), gte(jobs.shiftDay, today)),
  )!;

/** Condiciones de una búsqueda, compartidas por el listado y las alertas (TRA-05, TRA-13). */
export function matching(query: JobQuery, today: string): SQL | undefined {
  return and(
    openOn(today),
    query.category ? eq(jobs.category, query.category) : undefined,
    query.province ? eq(jobs.province, query.province) : undefined,
    query.schedule ? eq(jobs.schedule, query.schedule) : undefined,
    query.contract ? eq(jobs.contract, query.contract) : undefined,
    query.shiftDate ? eq(jobs.shiftDay, query.shiftDate) : undefined,
    query.company ? eq(jobs.companyId, query.company) : undefined,
    query.minSalaryCents
      ? and(eq(jobs.salaryPeriod, 'anual'), gte(jobs.salaryMaxCents, query.minSalaryCents))
      : undefined,
    query.q
      ? everyWord(query.q, (word) =>
          or(
            plainContains(jobs.searchText, word),
            // El nombre de la empresa se lee en cada tarjeta: también se busca por él. Se resuelve una
            // vez, no por oferta.
            sql`${jobs.companyId} = any(array(select ${companies.id} from ${companies} where ${containsWords(companies.name, word)}))`,
          ),
        )
      : undefined,
  );
}

/** Ofertas: búsqueda, recomendadas, publicación con salario obligatorio y denuncias. */
export class JobService {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly companies: CompanyService,
    private readonly profiles: ProfileService,
    private readonly ratings: RatingService,
  ) {}

  /** Tarjetas con la empresa, los inscritos (TRA-11) y el estado de mi candidatura. */
  async cards(viewerId: string, rows: JobRow[]): Promise<JobCard[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const [owners, totals, mine] = await Promise.all([
      this.companies.rows([...new Set(rows.map((row) => row.companyId))]),
      this.ctx.db
        .select({ jobId: applications.jobId, total: count() })
        .from(applications)
        .where(and(inArray(applications.jobId, ids), isNull(applications.withdrawnAt)))
        .groupBy(applications.jobId),
      this.ctx.db
        .select({ id: applications.id, jobId: applications.jobId, status: applications.status })
        .from(applications)
        .where(and(inArray(applications.jobId, ids), eq(applications.candidateId, viewerId))),
    ]);
    const hired = await this.ratings.hired(mine.map((row) => row.id));
    const applicants = new Map(totals.map((row) => [row.jobId, row.total]));
    const applied = new Map(mine.map((row) => [row.jobId, row]));
    const isSigned = (jobId: string) => hired.has(applied.get(jobId)?.id ?? '');
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      company: companyCard(owners.get(row.companyId)!, this.ctx.clock.now()),
      category: row.category,
      province: row.province,
      schedule: row.schedule,
      contract: row.contract,
      shiftDate: row.shiftDay,
      ...(row.shiftPlan ? { shiftPlan: row.shiftPlan } : {}),
      salary: {
        minCents: row.salaryMinCents,
        maxCents: row.salaryMaxCents,
        period: row.salaryPeriod,
        agreement: row.agreement,
      },
      publishedAt: row.publishedAt.toISOString(),
      applicants: applicants.get(row.id) ?? 0,
      applied: applied.get(row.id)?.status ?? null,
      ...(isSigned(row.id) ? { signed: true as const } : {}),
      open: this.isOpen(row),
    }));
  }

  private today = () => workDay(this.ctx.clock.now());

  /** Si hoy admite candidaturas. */
  isOpen = (row: JobRow): boolean =>
    !row.closedAt && !row.hiddenAt && (!row.shiftDay || row.shiftDay >= this.today());

  /** Las más recientes primero; con `after`, las que siguen a esa oferta. */
  private found(where: SQL | undefined, after?: JobRow): Promise<JobRow[]> {
    const older =
      after && sql`(${jobs.publishedAt}, ${jobs.id}) < (${after.publishedAt}, ${after.id})`;
    return this.ctx.db
      .select()
      .from(jobs)
      .where(and(where, older))
      .orderBy(desc(jobs.publishedAt), desc(jobs.id))
      .limit(JOBS_SHOWN);
  }

  /**
   * Una página de ofertas de empresas que alguien puede atender. Se piden más hasta llenarla: las de
   * una empresa que no se ve no pueden dejar la lista vacía. `next` es la última oferta leída.
   */
  private async offered(
    viewerId: string,
    where: SQL | undefined,
    after?: string,
  ): Promise<{ rows: JobRow[]; next?: string }> {
    const rows: JobRow[] = [];
    let last = after ? await this.row(after) : undefined;
    for (let round = 0; round < ROUNDS_MAX; round += 1) {
      const batch = await this.found(where, last);
      const closed = await this.companies.unattended(
        [...new Set(batch.map((row) => row.companyId))],
        viewerId,
      );
      for (const row of batch) {
        last = row;
        if (closed.has(row.companyId)) continue;
        // Con la página llena, la siguiente solo se ofrece si hay algo que enseñar en ella.
        if (rows.length === JOBS_SHOWN) return { rows, next: rows.at(-1)!.id };
        rows.push(row);
      }
      if (batch.length < JOBS_SHOWN) return { rows };
    }
    return { rows, next: last?.id };
  }

  async search(viewerId: string, { after, ...query }: JobSearch): Promise<JobList> {
    const { rows, next } = await this.offered(viewerId, matching(query, this.today()), after);
    return { jobs: await this.cards(viewerId, rows), ...(next ? { next } : {}) };
  }

  /** Cuántas ofertas de la búsqueda se publicaron después de `since`, hasta `FRESH_MAX`. */
  async freshCount(viewerId: string, query: JobQuery, since: Date): Promise<number> {
    const fresh = await this.ctx.db
      .select({ companyId: jobs.companyId })
      .from(jobs)
      .where(and(matching(query, this.today()), gt(jobs.publishedAt, since)))
      .orderBy(desc(jobs.publishedAt))
      .limit(FRESH_MAX);
    const closed = await this.companies.unattended(
      [...new Set(fresh.map((row) => row.companyId))],
      viewerId,
    );
    return fresh.filter((row) => !closed.has(row.companyId)).length;
  }

  /**
   * Ofertas recomendadas (TRA-07): puntúa cada oferta abierta por habilidades en común, sectores
   * a los que ya te has inscrito y provincia. Sin perfil ni candidaturas, las más recientes.
   */
  async recommended(viewerId: string): Promise<JobCard[]> {
    const [profile, { rows }, past, own] = await Promise.all([
      this.profiles.get(viewerId),
      this.offered(viewerId, openOn(this.today())),
      this.ctx.db
        .select({ category: jobs.category })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(eq(applications.candidateId, viewerId)),
      this.companies.mine(viewerId),
    ]);
    // Ni las ofertas a las que ya me inscribí ni las de mis propias empresas.
    const mine = new Set(own.map((company) => company.id));
    const cards = (await this.cards(viewerId, rows)).filter(
      (card) => !card.applied && !mine.has(card.company.id),
    );
    const skillsOf = new Map(rows.map((row) => [row.id, row.skills]));
    const categories = new Set(past.map((row) => row.category));
    const score = (card: JobCard) => jobScore(card, skillsOf.get(card.id)!, profile, categories);
    // El orden de llegada (más reciente primero) desempata: `sort` es estable.
    return [...cards].sort((a, b) => score(b) - score(a)).slice(0, RECOMMENDED_SHOWN);
  }

  /** Filas en el mismo orden que los identificadores pedidos. */
  async rowsOf(ids: string[]): Promise<JobRow[]> {
    if (!ids.length) return [];
    const rows = await this.ctx.db.select().from(jobs).where(inArray(jobs.id, ids));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => byId.get(id)!);
  }

  async row(id: string): Promise<JobRow> {
    const [row] = await this.ctx.db.select().from(jobs).where(eq(jobs.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /**
   * La ficha de una oferta retirada, o de una empresa que nadie atiende, solo la ve quien ya se
   * inscribió o la gestiona.
   */
  async get(viewerId: string, id: string): Promise<Job> {
    const row = await this.row(id);
    const [card] = await this.cards(viewerId, [row]);
    const team = row.hiddenAt ? await this.companies.isMember(viewerId, row.companyId) : false;
    // Retirada o sin nadie que la atienda: la siguen viendo quien se inscribió y su equipo.
    const gone = row.hiddenAt ? !team : await this.isUnattended(viewerId, row.companyId);
    if (gone && !card!.applied) throw new LumenError('NOT_FOUND');
    return {
      ...card!,
      ...(team ? await this.withdrawn(row, true) : {}),
      ...(card!.open && !card!.signed && (await this.clashes(viewerId, row))
        ? { clash: true as const }
        : {}),
      description: row.description,
      skills: row.skills,
      questions: row.questions,
    };
  }

  private async clashes(workerId: string, { shiftDay, shiftPlan }: JobRow): Promise<boolean> {
    if (!shiftDay) return false;
    return clashes(this.ctx.db, workerId, { startsOn: shiftDay, shiftPlan, hours: null });
  }

  /** Retirada por LUMEN, o en revisión por lo que han denunciado: nunca quién. */
  private async withdrawn(row: JobRow, detailed = false) {
    if (row.removedAt) return { removed: true as const };
    const reasons = detailed
      ? await this.ctx.db
          .selectDistinct({ reason: reports.reason })
          .from(reports)
          .where(eq(reports.jobId, row.id))
      : [];
    return {
      underReview: true as const,
      ...(reasons.length ? { reportedFor: reasons.map(({ reason }) => reason) } : {}),
    };
  }

  async isUnattended(viewerId: string, companyId: string): Promise<boolean> {
    return (await this.companies.unattended([companyId], viewerId)).has(companyId);
  }

  /** Ofertas abiertas de las empresas enlazadas con un restaurante de Comida (TRA-29). */
  async ofRestaurant(viewerId: string, restaurantId: string): Promise<JobCard[]> {
    const ids = await this.companies.idsOfRestaurant(restaurantId);
    if (!ids.length) return [];
    const { rows } = await this.offered(
      viewerId,
      and(openOn(this.today()), inArray(jobs.companyId, ids)),
    );
    return this.cards(viewerId, rows);
  }

  /** Página de empresa con sus ofertas abiertas (TRA-22). */
  async company(viewerId: string, companyId: string): Promise<Company> {
    const row = await this.companies.row(companyId);
    if (await this.isUnattended(viewerId, companyId)) throw new LumenError('NOT_FOUND');
    return {
      ...companyCard(row, this.ctx.clock.now()),
      description: row.description,
      rating: (await this.ratings.ofCompanies([companyId])).get(companyId) ?? null,
      jobs: (await this.search(viewerId, { company: companyId })).jobs,
    };
  }

  /**
   * Los textos no piden dinero ni datos. Lo que depende del día también se comprueba aquí: que el
   * turno no haya pasado ni quede a más de un año, y que llegue al salario mínimo (TRA-33).
   */
  private assertPublishable(input: JobCreate): void {
    const texts = input.questions.flatMap((q) => [q.text, ...(q.options ?? [])]);
    assertLegitimate(
      input.title,
      input.description,
      input.salary.agreement,
      input.skills.join(' '),
      input.shiftPlan?.place ?? '',
      ...texts,
    );
    if (texts.some(asksForbidden)) throw new LumenError('QUESTION_NOT_ALLOWED');
    const now = this.ctx.clock.now();
    const today = workDay(now);
    const day = input.contract === 'turno' ? input.shiftDate! : today;
    const floor = salaryFloorCents({ ...input, period: input.salary.period }, day);
    if (day < today || day > workDay(now, START_MAX_DAYS) || input.salary.minCents < floor) {
      throw new LumenError('VALIDATION_FAILED');
    }
  }

  /** Lo que se guarda de lo que escribe la empresa; las preguntas que ya estaban conservan su id. */
  private written(input: JobCreate, before: JobQuestion[] = []) {
    const { salary, questions, skills, shiftDate, shiftPlan, ...rest } = input;
    const shift = rest.contract === 'turno';
    return {
      ...rest,
      shiftDay: shift ? shiftDate! : null,
      shiftPlan: (shift && shiftPlan) || null,
      salaryMinCents: salary.minCents,
      salaryMaxCents: salary.maxCents,
      salaryPeriod: salary.period,
      agreement: salary.agreement,
      skills: [...new Set(skills)],
      questions: questions.map((question) => ({
        id: before.find((old) => sameQuestion(old, question))?.id ?? uuidv7(),
        ...question,
      })),
    };
  }

  /** Publica una oferta de la empresa. El salario y el convenio vienen validados (TRA-33). */
  async publish(actorId: string, companyId: string, input: JobCreate): Promise<Job> {
    await this.companies.assertManager(actorId, companyId);
    await this.companies.assertSeen(companyId);
    this.assertPublishable(input);
    const now = this.ctx.clock.now();
    const row = {
      id: uuidv7(),
      companyId,
      ...this.written(input),
      publishedAt: now,
    };
    const id = await exclusively(this.ctx, `jobs:${companyId}`, async (tx) => {
      // La misma oferta enviada dos veces seguidas es un reintento, no otra plaza.
      const [twin] = await tx
        .select({ id: jobs.id, hiddenAt: jobs.hiddenAt })
        .from(jobs)
        .where(
          and(
            eq(jobs.companyId, companyId),
            eq(jobs.title, row.title),
            eq(jobs.description, row.description),
            or(
              // Retirada por denuncias: publicarla otra vez igual sería saltarse la revisión.
              isNotNull(jobs.hiddenAt),
              and(
                isNull(jobs.closedAt),
                row.shiftDay ? eq(jobs.shiftDay, row.shiftDay) : isNull(jobs.shiftDay),
                gte(jobs.publishedAt, new Date(now.getTime() - RETRY_MS)),
              ),
            ),
          ),
        )
        .orderBy(sql`${jobs.hiddenAt} is null`)
        .limit(1);
      if (twin?.hiddenAt) throw new LumenError('CONTENT_REJECTED');
      if (twin) return twin.id;
      await this.companies.assertOpen(tx, companyId);
      await this.assertRoom(tx, companyId);
      await tx.insert(jobs).values(row);
      await this.companies.records.add(companyId, actorId, 'oferta-publicada', row.title, {
        db: tx,
      });
      return row.id;
    });
    return this.get(actorId, id);
  }

  private async assertRoom(tx: TrabajoDb, companyId: string): Promise<void> {
    const open = await tx.$count(jobs, and(eq(jobs.companyId, companyId), openOn(this.today())));
    if (open >= OPEN_JOBS_PER_COMPANY) throw new LumenError('LIMIT_REACHED');
  }

  /**
   * Corrige una oferta (TRA-16). Quien ya se inscribió lo hizo por unas condiciones: con gente
   * inscrita solo cambian los textos, el lugar del turno y las habilidades, y el sueldo, a mejor.
   * Retirada por denuncias no se toca, y al cambiarla las denuncias vuelven a contar, desde cero si
   * LUMEN ya la había dado por buena.
   */
  async update(actorId: string, id: string, input: JobCreate): Promise<Job> {
    const { companyId } = await this.row(id);
    await this.companies.assertManager(actorId, companyId);
    await this.companies.assertSeen(companyId);
    this.assertPublishable(input);
    await atomically(this.ctx, async (tx) => {
      // Bloqueada: quien se inscriba a la vez se inscribe en la de antes o en la nueva, no a medias.
      const [row] = await tx.select().from(jobs).where(eq(jobs.id, id)).for('update');
      if (!this.isOpen(row!)) throw new LumenError('JOB_CLOSED');
      const next = this.written(input, row!.questions);
      const changed = changesOf(row!, next);
      if (!changed.length) return;
      const applied = and(eq(applications.jobId, id), isNull(applications.withdrawnAt));
      if ((await tx.$count(applications, applied)) && !keepsDeal(row!, next)) {
        throw new LumenError('JOB_HAS_APPLICANTS');
      }
      if (row!.reviewedAt) await tx.delete(reports).where(eq(reports.jobId, id));
      await tx
        .update(jobs)
        .set({ ...next, reviewedAt: null })
        .where(eq(jobs.id, id));
      await this.companies.records.add(companyId, actorId, 'oferta-editada', next.title, {
        db: tx,
        changed,
      });
    });
    return this.get(actorId, id);
  }

  /** Ofertas de la empresa para su equipo: delante, las que hoy admiten a gente. */
  async ofCompany(actorId: string, companyId: string, after?: string): Promise<JobList> {
    await this.companies.role(actorId, companyId);
    const order = {
      rank: rankOf(sql`case when ${openOn(this.today())} then 0 else 1 end`),
      id: jobs.id,
    };
    const { rows, next } = pageOf(
      await this.ctx.db
        .select({ rank: order.rank, row: jobs })
        .from(jobs)
        .where(and(eq(jobs.companyId, companyId), following(order, after)))
        .orderBy(...inOrder(order))
        .limit(JOBS_SHOWN + 1),
      JOBS_SHOWN,
    );
    const cards = await this.cards(actorId, rows);
    const hired = rows.length
      ? await this.ctx.db
          .select({ jobId: contracts.jobId, total: count() })
          .from(contracts)
          .where(
            and(
              inArray(
                contracts.jobId,
                rows.map((row) => row.id),
              ),
              signed,
            ),
          )
          .groupBy(contracts.jobId)
      : [];
    const hires = new Map(hired.map((row) => [row.jobId, row.total]));
    const shown = await Promise.all(
      cards.map(async (card, i) => ({
        ...card,
        ...(hires.has(card.id) ? { hires: hires.get(card.id)! } : {}),
        ...(rows[i]!.hiddenAt ? await this.withdrawn(rows[i]!) : {}),
      })),
    );
    return { jobs: shown, ...(next ? { next } : {}) };
  }

  async close(actorId: string, id: string): Promise<void> {
    const { companyId } = await this.row(id);
    await this.companies.assertManager(actorId, companyId);
    await atomically(this.ctx, async (tx) => {
      const [closed] = await tx
        .update(jobs)
        .set({ closedAt: this.ctx.clock.now() })
        .where(and(eq(jobs.id, id), isNull(jobs.closedAt)))
        .returning();
      if (closed) {
        await this.companies.records.add(companyId, actorId, 'oferta-cerrada', closed.title, {
          db: tx,
        });
      }
    });
  }

  /** Vuelve a abrir una oferta cerrada: con sus candidaturas y su fecha, si aún se puede ofrecer. */
  async reopen(actorId: string, id: string): Promise<void> {
    const row = await this.row(id);
    await this.companies.assertManager(actorId, row.companyId);
    await this.companies.assertSeen(row.companyId);
    const today = this.today();
    if (row.hiddenAt || (row.shiftDay && row.shiftDay < today)) throw new LumenError('JOB_CLOSED');
    assertFloor(row, row.shiftDay ?? today);
    await exclusively(this.ctx, `jobs:${row.companyId}`, async (tx) => {
      await this.companies.assertOpen(tx, row.companyId);
      await this.assertRoom(tx, row.companyId);
      const [opened] = await tx
        .update(jobs)
        .set({ closedAt: null })
        .where(and(eq(jobs.id, id), isNotNull(jobs.closedAt)))
        .returning();
      if (opened) {
        await this.companies.records.add(row.companyId, actorId, 'oferta-reabierta', row.title, {
          db: tx,
        });
      }
    });
  }
}

type Written = Pick<JobRow, (typeof WRITTEN)[JobChange][number]>;

/** Qué columnas forman cada parte de una oferta, para apuntar qué se ha tocado. */
const WRITTEN = {
  puesto: ['title', 'category'],
  descripcion: ['description', 'skills'],
  sueldo: ['salaryMinCents', 'salaryMaxCents', 'salaryPeriod', 'agreement'],
  horario: ['contract', 'schedule', 'shiftDay', 'shiftPlan'],
  provincia: ['province'],
  preguntas: ['questions'],
} as const satisfies Record<JobChange, readonly (keyof JobRow)[]>;

const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b);

const changesOf = (before: Written, after: Written): JobChange[] =>
  JOB_CHANGES.filter((part) => WRITTEN[part].some((key) => !same(before[key], after[key])));

/** Si a quien ya se inscribió la oferta le sigue dando lo mismo o más. */
function keepsDeal(before: Written, after: Written): boolean {
  const fixed = ['contract', 'shiftDay', 'schedule', 'province', 'category', 'agreement'] as const;
  const plan = before.shiftPlan;
  return (
    fixed.every((key) => before[key] === after[key]) &&
    same(before.questions, after.questions) &&
    after.salaryMinCents >= before.salaryMinCents &&
    after.salaryMaxCents >= before.salaryMaxCents &&
    // Las ofertas antiguas no llevaban la hora ni la duración: se pueden completar.
    (!plan || (after.shiftPlan?.startsAt === plan.startsAt && after.shiftPlan.hours === plan.hours))
  );
}

/** Una oferta de otro año puede haberse quedado por debajo del mínimo de ahora. */
export function assertFloor(job: JobRow, day: string): void {
  const floor = salaryFloorCents({ schedule: job.schedule, period: job.salaryPeriod }, day);
  if (job.salaryMinCents < floor) throw new LumenError('SALARY_BELOW_MINIMUM');
}

const sameQuestion = (a: JobCreate['questions'][number], b: JobCreate['questions'][number]) =>
  a.text === b.text && JSON.stringify(a.options) === JSON.stringify(b.options);

export function jobScore(
  card: JobCard,
  skills: string[],
  profile: WorkProfile | null,
  categories: Set<string>,
): number {
  const known = new Set(profile?.skills ?? []);
  const shared = skills.filter((skill) => known.has(skill)).length;
  return (
    shared * SCORE.skill +
    (categories.has(card.category) ? SCORE.category : 0) +
    (profile && card.province === profile.province ? SCORE.province : 0) +
    (profile && card.province === 'remoto' ? SCORE.remote : 0)
  );
}
