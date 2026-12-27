import {
  JOB_REPORTS_TO_HIDE,
  LumenError,
  type CaseEvidence,
  type JobReport,
  type ModerationEnforcer,
  type ModerationTarget,
} from '@lumen/contracts';
import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { CompanyService } from './companies';
import { atomically, type TrabajoContext } from './context';
import type { JobRow } from './jobs';
import { companies, jobs, members, reports } from './schema';

/**
 * Denuncias de ofertas (TRA-36) y lo que Trabajo hace con las decisiones de moderación (TRV-07). Al
 * llegar al umbral la oferta deja de verse hasta que una persona de LUMEN decida.
 */
export class TrabajoModeration implements ModerationEnforcer {
  readonly hidesOnReports = true;

  constructor(
    private readonly ctx: TrabajoContext,
    private readonly companies: CompanyService,
  ) {}

  async remove(target: ModerationTarget, id: string): Promise<void> {
    const now = this.ctx.clock.now();
    if (target === 'oferta')
      await this.ctx.db
        .update(jobs)
        .set({
          hiddenAt: sql`coalesce(${jobs.hiddenAt}, ${now.toISOString()}::timestamptz)`,
          removedAt: now,
        })
        .where(eq(jobs.id, id));
  }

  /**
   * Tras revisarla una persona, las denuncias ya no la retiran solas: abren otro caso. Y quienes ya la
   * denunciaron no vuelven a contar aunque la empresa la corrija después.
   */
  async restore(target: ModerationTarget, id: string): Promise<void> {
    if (target !== 'oferta') return;
    await atomically(this.ctx, async (tx) => {
      await tx
        .update(jobs)
        .set({ hiddenAt: null, removedAt: null, reviewedAt: this.ctx.clock.now() })
        .where(eq(jobs.id, id));
      await tx.update(reports).set({ settled: true }).where(eq(reports.jobId, id));
    });
  }

  /**
   * Cuántas denuncias cuentan para retirarla sola: las de personas sin una medida y que no van juntas.
   * Tres del equipo de otra empresa son una voz, no tres.
   */
  private async independentReports(jobId: string): Promise<number> {
    const rows = await this.ctx.db
      .select({ id: reports.reporterId })
      .from(reports)
      .where(and(eq(reports.jobId, jobId), eq(reports.settled, false)));
    const ids = rows.map((row) => row.id);
    const [restricted, teams] = await Promise.all([
      this.ctx.identity.restrictedAmong(ids),
      this.ctx.db
        .select({ accountId: members.accountId, companyId: members.companyId })
        .from(members)
        .where(and(inArray(members.accountId, ids), eq(members.pending, false))),
    ]);
    const heard = new Set<string>();
    return ids.filter((id) => {
      if (restricted.has(id)) return false;
      const theirs = teams.filter((row) => row.accountId === id).map((row) => row.companyId);
      const repeated = theirs.some((companyId) => heard.has(companyId));
      theirs.forEach((companyId) => heard.add(companyId));
      return !repeated;
    }).length;
  }

  /** Si la empresa tiene alguna oferta retirada: lo que publique mientras tanto también se mira. */
  async hasHidden(companyId: string): Promise<boolean> {
    const hidden = and(eq(jobs.companyId, companyId), isNotNull(jobs.hiddenAt));
    return (await this.ctx.db.$count(jobs, hidden)) > 0;
  }

  private async job(id: string) {
    const [row] = await this.ctx.db.select().from(jobs).where(eq(jobs.id, id));
    return row;
  }

  /**
   * Responde de la oferta, o de la empresa (`cuenta`), quien es propietario de ella; las de prueba no
   * tienen a nadie.
   */
  async ownerOf(target: ModerationTarget, id: string) {
    const owner = (companyId: typeof jobs.companyId | typeof companies.id) =>
      and(
        eq(members.companyId, companyId),
        eq(members.role, 'propietario'),
        eq(members.pending, false),
      );
    const [row] =
      target === 'cuenta'
        ? await this.ctx.db
            .select({ accountId: members.accountId })
            .from(companies)
            .leftJoin(members, owner(companies.id))
            .where(eq(companies.id, id))
        : await this.ctx.db
            .select({ accountId: members.accountId })
            .from(jobs)
            .leftJoin(members, owner(jobs.companyId))
            .where(eq(jobs.id, id));
    return row ?? null;
  }

  async evidence(target: ModerationTarget, id: string): Promise<CaseEvidence> {
    const text = target === 'cuenta' ? await this.aboutCompany(id) : await this.aboutJob(id);
    return { text, mediaIds: [], messages: [], told: [] };
  }

  private async aboutJob(id: string): Promise<string | null> {
    const row = await this.job(id);
    return row ? this.jobText(row) : null;
  }

  /** Todo lo que la oferta enseña: lo que la hizo sospechosa puede estar en una pregunta o el lugar. */
  private async jobText(row: JobRow): Promise<string> {
    const company = (await this.companies.rows([row.companyId])).get(row.companyId);
    return [
      row.title,
      company?.name,
      `${row.salaryMinCents / 100} a ${row.salaryMaxCents / 100} €, ${row.salaryPeriod}, ${row.agreement}`,
      row.description,
      row.skills.join(', '),
      row.shiftPlan?.place,
      ...row.questions.map(({ text, options }) => [text, ...(options ?? [])].join(' · ')),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private async aboutCompany(id: string): Promise<string | null> {
    const [row] = await this.ctx.db.select().from(companies).where(eq(companies.id, id));
    return row ? `${row.name}\n\n${row.city}\n\n${row.description}` : null;
  }

  /** Denunciar una empresa abre un caso sobre quien responde de ella; aquí no se retira nada. */
  async reportCompany(
    reporterId: string,
    id: string,
  ): Promise<{ accountId: string | null; text: string | null }> {
    const [text, owner] = await Promise.all([this.aboutCompany(id), this.ownerOf('cuenta', id)]);
    if (!owner) throw new LumenError('NOT_FOUND');
    if (await this.companies.isMember(reporterId, id)) throw new LumenError('FORBIDDEN');
    return { ...owner, text };
  }

  /** Guarda la denuncia, una por persona, y dice de quién es la oferta y qué texto tiene. */
  async report(
    reporterId: string,
    id: string,
    { reason }: JobReport,
  ): Promise<{ accountId: string | null; text: string }> {
    const [row, owner] = await Promise.all([this.job(id), this.ownerOf('oferta', id)]);
    if (!row || !owner) throw new LumenError('NOT_FOUND');
    // El equipo no denuncia lo suyo: para retirar una oferta propia, la cierra.
    if (await this.companies.isMember(reporterId, row.companyId)) throw new LumenError('FORBIDDEN');
    await this.ctx.db
      .insert(reports)
      .values({ jobId: id, reporterId, reason, at: this.ctx.clock.now() })
      .onConflictDoNothing();
    if ((await this.independentReports(id)) >= JOB_REPORTS_TO_HIDE) {
      await atomically(this.ctx, async (tx) => {
        const hidden = await tx
          .update(jobs)
          .set({ hiddenAt: this.ctx.clock.now() })
          .where(and(eq(jobs.id, id), isNull(jobs.hiddenAt), isNull(jobs.reviewedAt)))
          .returning({ id: jobs.id });
        if (!hidden.length) return;
        // La empresa ve en su registro que se ha retirado; nunca quién la denunció.
        await this.companies.records.add(row.companyId, null, 'oferta-retirada', row.title, {
          db: tx,
        });
      });
    }
    return { ...owner, text: await this.jobText(row) };
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(reports).where(eq(reports.reporterId, accountId));
  }
}
