import {
  LumenError,
  type ApplicationStatus,
  type Company,
  type Job,
  type JobCard,
  type JobCreate,
  type JobQuery,
  type WorkProfile,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { containsWords, everyWord } from '@lumen/search';
import { and, count, desc, eq, gt, gte, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { companyCard, type CompanyService } from './companies';
import type { TrabajoContext } from './context';
import { assertLegitimate } from './fraud';
import type { ProfileService } from './profiles';
import type { RatingService } from './ratings';
import { applications, companies, jobs } from './schema';

export type JobRow = typeof jobs.$inferSelect;

const JOBS_SHOWN = 60;
const RECOMMENDED_SHOWN = 10;
/** Ofertas abiertas a la vez por empresa. */
const OPEN_JOBS_PER_COMPANY = 20;
/** Pesos del encaje con el perfil (TRA-07): manda lo que sabes hacer. */
const SCORE = { skill: 3, category: 2, province: 2, remote: 1 } as const;

const visible = and(isNull(jobs.closedAt), isNull(jobs.hiddenAt));

/** Condiciones de una búsqueda, compartidas por el listado y las alertas (TRA-05, TRA-13). */
export function matching(query: JobQuery): SQL | undefined {
  return and(
    visible,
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
            containsWords([jobs.title, jobs.description, jobs.province], word),
            // El nombre de la empresa se lee en cada tarjeta: también se busca por él.
            sql`exists (select 1 from ${companies} where ${companies.id} = ${jobs.companyId} and ${containsWords(companies.name, word)})`,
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
      open: !row.closedAt && !row.hiddenAt,
    }));
  }

  private found(where: SQL | undefined): Promise<JobRow[]> {
    return this.ctx.db
      .select()
      .from(jobs)
      .where(where)
      .orderBy(desc(jobs.publishedAt), desc(jobs.id))
      .limit(JOBS_SHOWN);
  }

  /** Ofertas abiertas de empresas que alguien puede atender. */
  private async offered(viewerId: string, where: SQL | undefined): Promise<JobRow[]> {
    const rows = await this.found(where);
    const closed = await this.companies.unattended(viewerId, [
      ...new Set(rows.map((row) => row.companyId)),
    ]);
    return rows.filter((row) => !closed.has(row.companyId));
  }

  async search(viewerId: string, query: JobQuery): Promise<JobCard[]> {
    return this.cards(viewerId, await this.offered(viewerId, matching(query)));
  }

  /** Cuántas ofertas de la búsqueda se publicaron después de `since`. */
  async freshCount(viewerId: string, query: JobQuery, since: Date): Promise<number> {
    const fresh = await this.ctx.db
      .select({ companyId: jobs.companyId, total: count() })
      .from(jobs)
      .where(and(matching(query), gt(jobs.publishedAt, since)))
      .groupBy(jobs.companyId);
    const closed = await this.companies.unattended(
      viewerId,
      fresh.map((row) => row.companyId),
    );
    return fresh.reduce((sum, row) => sum + (closed.has(row.companyId) ? 0 : row.total), 0);
  }

  /**
   * Ofertas recomendadas (TRA-07): puntúa cada oferta abierta por habilidades en común, sectores
   * a los que ya te has inscrito y provincia. Sin perfil ni candidaturas, las más recientes.
   */
  async recommended(viewerId: string): Promise<JobCard[]> {
    const [profile, rows, past, own] = await Promise.all([
      this.profiles.get(viewerId),
      this.offered(viewerId, visible),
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
    if (!card!.applied && (row.hiddenAt || (await this.isUnattended(viewerId, row.companyId))))
      throw new LumenError('NOT_FOUND');
    return { ...card!, description: row.description, skills: row.skills, questions: row.questions };
  }

  async isUnattended(viewerId: string, companyId: string): Promise<boolean> {
    return (await this.companies.unattended(viewerId, [companyId])).has(companyId);
  }

  /** Ofertas abiertas de las empresas enlazadas con un restaurante de Comida (TRA-29). */
  async ofRestaurant(viewerId: string, restaurantId: string): Promise<JobCard[]> {
    const ids = await this.companies.idsOfRestaurant(restaurantId);
    if (!ids.length) return [];
    return this.cards(
      viewerId,
      await this.offered(viewerId, and(visible, inArray(jobs.companyId, ids))),
    );
  }

  /** Página de empresa con sus ofertas abiertas (TRA-22). */
  async company(viewerId: string, companyId: string): Promise<Company> {
    const row = await this.companies.row(companyId);
    if (await this.isUnattended(viewerId, companyId)) throw new LumenError('NOT_FOUND');
    return {
      ...companyCard(row),
      description: row.description,
      rating: (await this.ratings.ofCompanies([companyId])).get(companyId) ?? null,
      jobs: await this.search(viewerId, { company: companyId }),
    };
  }

  /** Publica una oferta de la empresa. El salario y el convenio ya vienen validados (TRA-33). */
  async publish(actorId: string, companyId: string, input: JobCreate): Promise<Job> {
    await this.companies.assertManager(actorId, companyId);
    assertLegitimate(input.title, input.description, ...input.questions.map((q) => q.text));
    const open = await this.found(matching({ company: companyId }));
    if (open.length >= OPEN_JOBS_PER_COMPANY) throw new LumenError('CONFLICT');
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
      reviewedAt: null,
    };
    await this.ctx.db.insert(jobs).values(row);
    await this.companies.log(companyId, actorId, 'oferta-publicada', row.title);
    return this.get(actorId, row.id);
  }

  /** Ofertas de la empresa, abiertas y cerradas, para quien la gestiona. */
  async ofCompany(actorId: string, companyId: string): Promise<JobCard[]> {
    await this.companies.role(actorId, companyId);
    return this.cards(actorId, await this.found(eq(jobs.companyId, companyId)));
  }

  async close(actorId: string, id: string): Promise<void> {
    const row = await this.row(id);
    await this.companies.assertManager(actorId, row.companyId);
    if (row.closedAt) return;
    await this.ctx.db.update(jobs).set({ closedAt: this.ctx.clock.now() }).where(eq(jobs.id, id));
    await this.companies.log(row.companyId, actorId, 'oferta-cerrada', row.title);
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
