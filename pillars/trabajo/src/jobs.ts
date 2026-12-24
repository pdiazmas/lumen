import {
  JOB_REPORTS_TO_HIDE,
  LumenError,
  salaryFloorCents,
  type ApplicationStatus,
  type Company,
  type Job,
  type JobCard,
  type JobCreate,
  type JobQuery,
  type JobReport,
  type WorkProfile,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { companyCard, type CompanyService } from './companies';
import { exclusively, type TrabajoContext } from './context';
import { asksForbidden, assertLegitimate } from './fraud';
import { workDay } from './localtime';
import type { ProfileService } from './profiles';
import type { RatingService } from './ratings';
import { applications, jobs, reports } from './schema';

export type JobRow = typeof jobs.$inferSelect;

const JOBS_SHOWN = 60;
const RECOMMENDED_SHOWN = 10;
/** Ofertas abiertas a la vez por empresa. */
const OPEN_JOBS_PER_COMPANY = 20;
/** Pesos del encaje con el perfil (TRA-07): manda lo que sabes hacer. */
const SCORE = { skill: 3, category: 2, province: 2, remote: 1 } as const;

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);
/** Ofertas en las que hoy alguien se puede inscribir: un turno que ya pasó no cuenta. */
export const openOn = (today: string): SQL =>
  and(
    isNull(jobs.closedAt),
    isNull(jobs.hiddenAt),
    or(isNull(jobs.shiftDay), gte(jobs.shiftDay, today)),
  )!;

/** Condiciones de una búsqueda, compartidas por el listado y las alertas (TRA-05, TRA-13). */
export function matching(query: JobQuery, today: string): SQL | undefined {
  const pattern = query.q ? `%${escapeLike(query.q)}%` : null;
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
    pattern ? or(ilike(jobs.title, pattern), ilike(jobs.description, pattern)) : undefined,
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
        .where(inArray(applications.jobId, ids))
        .groupBy(applications.jobId),
      this.ctx.db
        .select({ jobId: applications.jobId, status: applications.status })
        .from(applications)
        .where(and(inArray(applications.jobId, ids), eq(applications.candidateId, viewerId))),
    ]);
    const applicants = new Map(totals.map((row) => [row.jobId, row.total]));
    const applied = new Map<string, ApplicationStatus>(mine.map((row) => [row.jobId, row.status]));
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      company: companyCard(owners.get(row.companyId)!),
      category: row.category,
      province: row.province,
      schedule: row.schedule,
      contract: row.contract,
      shiftDate: row.shiftDay,
      salary: {
        minCents: row.salaryMinCents,
        maxCents: row.salaryMaxCents,
        period: row.salaryPeriod,
        agreement: row.agreement,
      },
      publishedAt: row.publishedAt.toISOString(),
      applicants: applicants.get(row.id) ?? 0,
      applied: applied.get(row.id) ?? null,
      open: this.isOpen(row),
    }));
  }

  private today = () => workDay(this.ctx.clock.now());

  /** Si hoy admite candidaturas. */
  isOpen = (row: JobRow): boolean =>
    !row.closedAt && !row.hiddenAt && (!row.shiftDay || row.shiftDay >= this.today());

  private found(where: SQL | undefined, first?: SQL): Promise<JobRow[]> {
    return this.ctx.db
      .select()
      .from(jobs)
      .where(where)
      .orderBy(...(first ? [first] : []), desc(jobs.publishedAt), desc(jobs.id))
      .limit(JOBS_SHOWN);
  }

  async search(viewerId: string, query: JobQuery): Promise<JobCard[]> {
    return this.cards(viewerId, await this.found(matching(query, this.today())));
  }

  /** Cuántas ofertas de la búsqueda se publicaron después de `since`. */
  async freshCount(query: JobQuery, since: Date): Promise<number> {
    const [row] = await this.ctx.db
      .select({ total: count() })
      .from(jobs)
      .where(and(matching(query, this.today()), gt(jobs.publishedAt, since)));
    return row?.total ?? 0;
  }

  /**
   * Ofertas recomendadas (TRA-07): puntúa cada oferta abierta por habilidades en común, sectores
   * a los que ya te has inscrito y provincia. Sin perfil ni candidaturas, las más recientes.
   */
  async recommended(viewerId: string): Promise<JobCard[]> {
    const [profile, rows, past, own] = await Promise.all([
      this.profiles.get(viewerId),
      this.found(openOn(this.today())),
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

  /** La ficha de una oferta retirada solo la ve quien ya se inscribió o la gestiona. */
  async get(viewerId: string, id: string): Promise<Job> {
    const row = await this.row(id);
    const [card] = await this.cards(viewerId, [row]);
    const team = row.hiddenAt ? await this.companies.isMember(viewerId, row.companyId) : false;
    if (row.hiddenAt && !card!.applied && !team) throw new LumenError('NOT_FOUND');
    return {
      ...card!,
      ...(team ? { underReview: true as const } : {}),
      description: row.description,
      skills: row.skills,
      questions: row.questions,
    };
  }

  /** Ofertas abiertas de las empresas enlazadas con un restaurante de Comida (TRA-29). */
  async ofRestaurant(viewerId: string, restaurantId: string): Promise<JobCard[]> {
    const ids = await this.companies.idsOfRestaurant(restaurantId);
    if (!ids.length) return [];
    return this.cards(
      viewerId,
      await this.found(and(openOn(this.today()), inArray(jobs.companyId, ids))),
    );
  }

  /** Página de empresa con sus ofertas abiertas (TRA-22). */
  async company(viewerId: string, companyId: string): Promise<Company> {
    const row = await this.companies.row(companyId);
    return {
      ...companyCard(row),
      description: row.description,
      rating: (await this.ratings.ofCompanies([companyId])).get(companyId) ?? null,
      jobs: await this.search(viewerId, { company: companyId }),
    };
  }

  /**
   * Publica una oferta de la empresa. El salario y el convenio vienen validados (TRA-33); aquí se
   * comprueba lo que depende del día: que el turno no haya pasado y que llegue al salario mínimo.
   */
  async publish(actorId: string, companyId: string, input: JobCreate): Promise<Job> {
    await this.companies.assertManager(actorId, companyId);
    const texts = input.questions.flatMap((q) => [q.text, ...(q.options ?? [])]);
    assertLegitimate(
      input.title,
      input.description,
      input.salary.agreement,
      input.skills.join(' '),
      ...texts,
    );
    if (texts.some(asksForbidden)) throw new LumenError('CONTENT_REJECTED');
    const today = this.today();
    const day = input.contract === 'turno' ? input.shiftDate! : today;
    const floor = salaryFloorCents({ ...input, period: input.salary.period }, day);
    if (day < today || input.salary.minCents < floor) throw new LumenError('VALIDATION_FAILED');
    const { salary, questions, skills, shiftDate, ...rest } = input;
    const row: JobRow = {
      id: uuidv7(),
      companyId,
      ...rest,
      shiftDay: rest.contract === 'turno' ? (shiftDate ?? null) : null,
      salaryMinCents: salary.minCents,
      salaryMaxCents: salary.maxCents,
      salaryPeriod: salary.period,
      agreement: salary.agreement,
      skills: [...new Set(skills)],
      questions: questions.map((question) => ({ id: uuidv7(), ...question })),
      publishedAt: this.ctx.clock.now(),
      closedAt: null,
      hiddenAt: null,
    };
    await exclusively(this.ctx, `jobs:${companyId}`, async (tx) => {
      const [open] = await tx
        .select({ total: count() })
        .from(jobs)
        .where(and(eq(jobs.companyId, companyId), openOn(today)));
      if (open!.total >= OPEN_JOBS_PER_COMPANY) throw new LumenError('LIMIT_REACHED');
      await tx.insert(jobs).values(row);
      await this.companies.log(companyId, actorId, 'oferta-publicada', row.title, { db: tx });
    });
    return this.get(actorId, row.id);
  }

  /** Ofertas de la empresa, abiertas y cerradas, para quien la gestiona. */
  async ofCompany(actorId: string, companyId: string): Promise<JobCard[]> {
    await this.companies.role(actorId, companyId);
    // Las cerradas, al final: si no caben todas, las que se cortan son las antiguas.
    const rows = await this.found(eq(jobs.companyId, companyId), sql`${jobs.closedAt} is not null`);
    const cards = await this.cards(actorId, rows);
    return cards.map((card, i) => ({
      ...card,
      ...(rows[i]!.hiddenAt ? { underReview: true as const } : {}),
    }));
  }

  async close(actorId: string, id: string): Promise<void> {
    const row = await this.row(id);
    await this.companies.assertManager(actorId, row.companyId);
    if (row.closedAt) return;
    await this.ctx.db.update(jobs).set({ closedAt: this.ctx.clock.now() }).where(eq(jobs.id, id));
    await this.companies.log(row.companyId, actorId, 'oferta-cerrada', row.title);
  }

  /**
   * Denuncia de una oferta (TRA-36). Cada persona cuenta una vez; al llegar al umbral la oferta
   * se retira de la búsqueda hasta que alguien de LUMEN la revise.
   */
  async report(reporterId: string, id: string, { reason }: JobReport): Promise<void> {
    const row = await this.row(id);
    // El equipo no denuncia lo suyo: para retirar una oferta propia, la cierra.
    if (await this.companies.isMember(reporterId, row.companyId)) throw new LumenError('FORBIDDEN');
    await this.ctx.db
      .insert(reports)
      .values({ jobId: id, reporterId, reason, at: this.ctx.clock.now() })
      .onConflictDoNothing();
    const [{ total } = { total: 0 }] = await this.ctx.db
      .select({ total: count() })
      .from(reports)
      .where(eq(reports.jobId, id));
    if (total < JOB_REPORTS_TO_HIDE) return;
    const hidden = await this.ctx.db
      .update(jobs)
      .set({ hiddenAt: this.ctx.clock.now() })
      .where(and(eq(jobs.id, id), isNull(jobs.hiddenAt)))
      .returning({ id: jobs.id });
    // La empresa ve en su registro que se ha retirado; nunca quién la denunció.
    if (hidden.length) await this.companies.log(row.companyId, null, 'oferta-retirada', row.title);
  }

  /** Denuncias que ha puesto una persona: para su copia de datos. */
  async reportsBy(reporterId: string) {
    const rows = await this.ctx.db
      .select({ job: jobs.title, reason: reports.reason, at: reports.at })
      .from(reports)
      .innerJoin(jobs, eq(jobs.id, reports.jobId))
      .where(eq(reports.reporterId, reporterId));
    return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(reports).where(eq(reports.reporterId, accountId));
  }
}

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
