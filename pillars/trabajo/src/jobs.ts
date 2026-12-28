import { isDeepStrictEqual } from 'node:util';
import {
  FRESH_MAX,
  JOB_CHANGES,
  LumenError,
  START_MAX_DAYS,
  isShiftOver,
  offerTexts,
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
import { plain as plainColumn } from '@lumen/search';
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
import type { PgColumn } from 'drizzle-orm/pg-core';
import { companyCard, type CompanyService } from './companies';
import {
  atomically,
  exclusively,
  retriedSince,
  type TrabajoContext,
  type TrabajoDb,
} from './context';
import { signed } from './contract-state';
import { asksForbidden, assertLegitimate, plain } from './fraud';
import { isOpenAt, isStale, openAt, visibility } from './open-jobs';
import type { ProfileService } from './profiles';
import { following, inOrder, pageOf, rankOf } from './ranked';
import type { RatingService } from './ratings';
import { applications, companies, contracts, jobs, reports } from './schema';
import { clashes } from './shifts';
import { sameTrade, searchWords, skillKey, wordPattern, type SearchWord } from './words';

export type JobRow = typeof jobs.$inferSelect;

const JOBS_SHOWN = 60;
/** Cuántas tandas se leen como mucho para llenar una página. */
const ROUNDS_MAX = 10;
const RECOMMENDED_SHOWN = 10;
/** Ofertas abiertas a la vez por empresa. */
const OPEN_JOBS_PER_COMPANY = 20;
/** Pesos del encaje con el perfil (TRA-07): manda lo que sabes hacer. */
const SCORE = { skill: 3, trade: 3, category: 2, province: 2, remote: 1 } as const;

/** Si el texto, ya sin tildes ni mayúsculas, lleva esa palabra. */
const hasWord = (column: SQL | PgColumn, form: string) => sql`${column} ~ ${wordPattern(form)}`;

/** Si la oferta tiene la palabra en el texto, el sector, la jornada, el contrato, lo que pide o la empresa. */
const says = ({ forms, categories, schedules, contracts: kinds }: SearchWord) =>
  or(
    ...forms.map((form) => hasWord(jobs.searchText, form)),
    categories.length ? inArray(jobs.category, categories) : undefined,
    schedules.length ? inArray(jobs.schedule, schedules) : undefined,
    kinds.length ? inArray(jobs.contract, kinds) : undefined,
    sql`exists (select 1 from unnest(${jobs.skills}) skill where ${hasWord(plainColumn(sql`skill`), forms[0]!)})`,
    // El nombre de la empresa se lee en cada tarjeta: también se busca por él. Se resuelve una vez, no
    // por oferta.
    sql`${jobs.companyId} = any(array(select ${companies.id} from ${companies} where ${hasWord(companies.searchName, forms[0]!)}))`,
  );

/** Los turnos sin día, al final: se ordena por cuándo se trabaja. */
const shiftOrder = sql`coalesce(${jobs.shiftDay}, '9999')`;

/** Condiciones de una búsqueda, compartidas por el listado y las alertas (TRA-05, TRA-13). */
export function matching(query: JobQuery, now: Date): SQL | undefined {
  return and(
    openAt(now),
    query.category ? eq(jobs.category, query.category) : undefined,
    query.province ? eq(jobs.province, query.province) : undefined,
    query.schedule ? eq(jobs.schedule, query.schedule) : undefined,
    query.contract ? eq(jobs.contract, query.contract) : undefined,
    query.shiftDate ? eq(jobs.shiftDay, query.shiftDate) : undefined,
    query.company ? eq(jobs.companyId, query.company) : undefined,
    query.minSalaryCents
      ? and(eq(jobs.salaryPeriod, 'anual'), gte(jobs.salaryMaxCents, query.minSalaryCents))
      : undefined,
    // De signos sueltos no hay nada que buscar: «%» no son todas.
    query.q && !/[\p{L}\p{N}]/u.test(query.q) ? sql`false` : undefined,
    ...(query.q ? searchWords(query.q).map(says) : []),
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
    const sent = mine.map((row) => row.id);
    const [hired, contracted] = await Promise.all([
      this.ratings.hired(sent),
      this.ratings.contracted(sent, this.today()),
    ]);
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
      ...(isSigned(row.id)
        ? { signed: true as const }
        : contracted.has(applied.get(row.id)?.id ?? '')
          ? { toSign: true as const }
          : {}),
      open: this.isOpen(row),
    }));
  }

  private today = () => workDay(this.ctx.clock.now());

  /** Si hoy admite candidaturas. */
  isOpen = (row: JobRow): boolean => isOpenAt(row, this.ctx.clock.now());

  private isPast = ({ shiftDay, shiftPlan }: JobRow): boolean =>
    Boolean(shiftDay && isShiftOver(shiftDay, shiftPlan, this.ctx.clock.now()));

  /** Las más recientes primero, o los turnos por su día; con `after`, las que siguen a esa oferta. */
  private found(where: SQL | undefined, byDay: boolean, after?: JobRow): Promise<JobRow[]> {
    const rest = byDay
      ? after && sql`(${shiftOrder}, ${jobs.id}) > (${after.shiftDay ?? '9999'}, ${after.id})`
      : after && sql`(${jobs.publishedAt}, ${jobs.id}) < (${after.publishedAt}, ${after.id})`;
    return this.ctx.db
      .select()
      .from(jobs)
      .where(and(where, rest))
      .orderBy(...(byDay ? [shiftOrder, jobs.id] : [desc(jobs.publishedAt), desc(jobs.id)]))
      .limit(JOBS_SHOWN);
  }

  /**
   * Una página de ofertas de empresas que alguien puede atender. Se piden más hasta llenarla: las de
   * una empresa que no se ve no pueden dejar la lista vacía. `next` es la última oferta leída.
   */
  private async offered(
    viewerId: string,
    where: SQL | undefined,
    { after, byDay = false }: { after?: string; byDay?: boolean } = {},
  ): Promise<{ rows: JobRow[]; next?: string }> {
    const rows: JobRow[] = [];
    let last = after ? await this.row(after) : undefined;
    for (let round = 0; round < ROUNDS_MAX; round += 1) {
      const batch = await this.found(where, byDay, last);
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

  async search(viewerId: string, { after, order, ...query }: JobSearch): Promise<JobList> {
    const { rows, next } = await this.offered(
      viewerId,
      matching(query, this.ctx.clock.now()),
      // De los turnos sueltos importa cuándo se trabaja, no cuándo se publicaron; en una alerta, lo
      // nuevo va delante.
      {
        after,
        byDay: order !== 'recientes' && (query.schedule === 'horas' || query.contract === 'turno'),
      },
    );
    return { jobs: await this.cards(viewerId, rows), ...(next ? { next } : {}) };
  }

  /** Cuántas ofertas de la búsqueda se publicaron después de `since`, hasta `FRESH_MAX`. */
  async freshCount(viewerId: string, query: JobQuery, since: Date): Promise<number> {
    const fresh = await this.ctx.db
      .select({ companyId: jobs.companyId })
      .from(jobs)
      .where(and(matching(query, this.ctx.clock.now()), gt(jobs.publishedAt, since)))
      .orderBy(desc(jobs.publishedAt))
      .limit(FRESH_MAX);
    const closed = await this.companies.unattended(
      [...new Set(fresh.map((row) => row.companyId))],
      viewerId,
    );
    return fresh.filter((row) => !closed.has(row.companyId)).length;
  }

  /**
   * Ofertas recomendadas (TRA-07): las de tu oficio, las que piden algo que sabes hacer y las de los
   * sectores a los que ya te has inscrito; la provincia ordena. Sin perfil, las más recientes.
   */
  async recommended(viewerId: string): Promise<JobList> {
    const [profile, { rows }, past, own] = await Promise.all([
      this.profiles.get(viewerId),
      this.offered(viewerId, openAt(this.ctx.clock.now())),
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
    if (!profile) return { jobs: cards.slice(0, RECOMMENDED_SHOWN), needsProfile: true };
    const fitting = cards
      .map((card) => ({ card, score: jobScore(card, skillsOf.get(card.id)!, profile, categories) }))
      .filter(({ score }) => score > 0)
      // El orden de llegada (más reciente primero) desempata: `sort` es estable.
      .sort((a, b) => b.score - a.score);
    return {
      jobs: fitting.slice(0, RECOMMENDED_SHOWN).map(({ card }) => card),
      ...(cards.length && !fitting.length ? { noMatch: true as const } : {}),
    };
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
    const team = card!.open ? false : await this.companies.isMember(viewerId, row.companyId);
    // Retirada o sin nadie que la atienda: la siguen viendo quien se inscribió y su equipo.
    const gone = row.hiddenAt ? !team : await this.isUnattended(viewerId, row.companyId);
    if (gone && !card!.applied) throw new LumenError('NOT_FOUND');
    return {
      ...card!,
      ...(team && row.hiddenAt ? await this.withdrawn(row, true) : {}),
      ...(team ? visibility(row, this.ctx.clock.now()) : {}),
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
          .where(and(eq(reports.jobId, row.id), eq(reports.settled, false)))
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
      and(openAt(this.ctx.clock.now()), inArray(jobs.companyId, ids)),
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
    assertLegitimate(...offerTexts(input), input.salary.agreement);
    if (texts.some(asksForbidden)) throw new LumenError('QUESTION_NOT_ALLOWED');
    const now = this.ctx.clock.now();
    const today = workDay(now);
    const day = input.contract === 'turno' ? input.shiftDate! : today;
    const floor = salaryFloorCents({ ...input, period: input.salary.period }, day);
    const over = input.contract === 'turno' && isShiftOver(day, input.shiftPlan, now);
    if (over || day > workDay(now, START_MAX_DAYS) || input.salary.minCents < floor) {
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
    await this.companies.assertRecruiter(actorId, companyId);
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
      const known = await tx
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.companyId, companyId),
            or(
              isNotNull(jobs.hiddenAt),
              and(isNull(jobs.closedAt), gte(jobs.publishedAt, retriedSince(now))),
            ),
          ),
        );
      // Retirada por denuncias: publicarla otra vez, aunque cambie un punto o las mayúsculas, sería
      // saltarse la revisión.
      if (known.some((job) => job.hiddenAt && saysTheSame(job, row))) {
        throw new LumenError('CONTENT_REJECTED');
      }
      // La misma oferta enviada dos veces seguidas es un reintento, no otra plaza. Con otra hora u otro
      // sueldo es otra oferta.
      const twin = known.find(
        (job) => !job.hiddenAt && !changesOf(job, this.written(input, job.questions)).length,
      );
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
    const open = await tx.$count(
      jobs,
      and(eq(jobs.companyId, companyId), openAt(this.ctx.clock.now())),
    );
    if (open >= OPEN_JOBS_PER_COMPANY) throw new LumenError('LIMIT_REACHED');
  }

  /**
   * Corrige una oferta (TRA-16). Quien ya se inscribió lo hizo por unas condiciones: con gente
   * inscrita solo cambian los textos, el lugar del turno y las habilidades, y el sueldo, a mejor.
   * Retirada por denuncias no se toca. Si LUMEN la había dado por buena, al cambiar los textos vuelven
   * a contar las denuncias nuevas.
   */
  async update(actorId: string, id: string, input: JobCreate): Promise<Job> {
    const { companyId } = await this.row(id);
    await this.companies.assertRecruiter(actorId, companyId);
    await this.companies.assertSeen(companyId);
    this.assertPublishable(input);
    await atomically(this.ctx, async (tx) => {
      // Bloqueada: quien se inscriba a la vez se inscribe en la de antes o en la nueva, no a medias.
      const [row] = await tx.select().from(jobs).where(eq(jobs.id, id)).for('update');
      // Cerrada también se corrige: subir el sueldo puede hacer falta para contratar a quien ya se eligió.
      if (row!.hiddenAt || this.isPast(row!)) throw new LumenError('JOB_CLOSED');
      const next = this.written(input, row!.questions);
      const changed = changesOf(row!, next);
      if (!changed.length) return;
      const applied = and(eq(applications.jobId, id), isNull(applications.withdrawnAt));
      if ((await tx.$count(applications, applied)) && !keepsDeal(row!, next)) {
        throw new LumenError('JOB_HAS_APPLICANTS');
      }
      // LUMEN dio por buenos los textos: cambiar solo el sueldo no los vuelve a poner en duda.
      const reviewedAt = changed.every((part) => part === 'sueldo') ? row!.reviewedAt : null;
      await tx
        .update(jobs)
        .set({ ...next, reviewedAt })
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
    const role = await this.companies.role(actorId, companyId);
    const order = {
      rank: rankOf(sql`case when ${openAt(this.ctx.clock.now())} then 0 else 1 end`),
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
    // Lo que hay por mirar solo se lo dice a quien puede mirarlo.
    const unopened = role === 'empleado' ? new Map<string, number>() : await this.unopened(rows);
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
        ...(unopened.has(card.id) ? { unopened: unopened.get(card.id)! } : {}),
        ...(rows[i]!.hiddenAt ? await this.withdrawn(rows[i]!) : {}),
        ...visibility(rows[i]!, this.ctx.clock.now()),
      })),
    );
    return { jobs: shown, ...(next ? { next } : {}) };
  }

  /** Candidaturas de cada oferta que nadie ha abierto; en un turno pasado ya no hay nada que decidir. */
  private async unopened(rows: JobRow[]): Promise<Map<string, number>> {
    const ids = rows.filter((row) => !this.isPast(row)).map((row) => row.id);
    if (!ids.length) return new Map();
    const waiting = await this.ctx.db
      .select({ jobId: applications.jobId, total: count() })
      .from(applications)
      .where(and(inArray(applications.jobId, ids), eq(applications.status, 'enviada')))
      .groupBy(applications.jobId);
    return new Map(waiting.map((row) => [row.jobId, row.total]));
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

  /** Vuelve a abrir una oferta cerrada, o que nadie renovó: con sus candidaturas y su fecha, si aún se puede ofrecer. */
  async reopen(actorId: string, id: string): Promise<void> {
    const row = await this.row(id);
    await this.companies.assertRecruiter(actorId, row.companyId);
    await this.companies.assertSeen(row.companyId);
    const today = this.today();
    if (row.hiddenAt || this.isPast(row)) throw new LumenError('JOB_CLOSED');
    const now = this.ctx.clock.now();
    assertFloor(row, row.shiftDay ?? today);
    await exclusively(this.ctx, `jobs:${row.companyId}`, async (tx) => {
      await this.companies.assertOpen(tx, row.companyId);
      await this.assertRoom(tx, row.companyId);
      const [opened] = await tx
        .update(jobs)
        .set({ closedAt: null, renewedAt: now })
        .where(and(eq(jobs.id, id), isStale(row, now) ? undefined : isNotNull(jobs.closedAt)))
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

/** El mismo texto, sin contar mayúsculas, signos ni espacios. */
const words = (text: string) => plain(text).replace(/[^\p{L}\p{N}]/gu, '');
const saysTheSame = (a: Written, b: Written) =>
  words(a.title) === words(b.title) && words(a.description) === words(b.description);

const sameQuestion = (a: JobCreate['questions'][number], b: JobCreate['questions'][number]) =>
  a.text === b.text && JSON.stringify(a.options) === JSON.stringify(b.options);

export function jobScore(
  card: JobCard,
  skills: string[],
  profile: WorkProfile,
  categories: Set<string>,
): number {
  const known = new Set(profile.skills.map(skillKey));
  const shared = skills.filter((skill) => known.has(skillKey(skill))).length;
  const trade = sameTrade(card.title, [
    profile.headline,
    ...profile.experience.map(({ role }) => role),
  ]);
  const fit =
    shared * SCORE.skill +
    (trade ? SCORE.trade : 0) +
    (categories.has(card.category) ? SCORE.category : 0);
  // Estar cerca no basta: a una enfermera no le sirve un puesto de programadora al lado de casa.
  if (!fit) return 0;
  const near = card.province === profile.province ? SCORE.province : 0;
  return fit + near + (card.province === 'remoto' ? SCORE.remote : 0);
}
