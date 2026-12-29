import { APPEAL_WINDOW_DAYS, EVIDENCE_DAYS } from '@lumen/contracts';
import { and, eq, inArray, isNotNull, lt, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { decisionsInForce } from './cases';
import type { ModerationContext } from './context';
import type { ReplyService } from './replies';
import { appeals, cases, decisions, mediaChecks, notices, reports } from './schema';

const DAY_MS = 86_400_000;
/** Cuánto se recuerda que una foto ya se miró. */
const MEDIA_CHECK_DAYS = 365;

/** Lo que se borra al cerrar una cuenta y al pasar los plazos (docs/RETENCION.md). */
export class RetentionService {
  constructor(
    private readonly ctx: ModerationContext,
    private readonly replies: ReplyService,
  ) {}

  /**
   * Al borrar una cuenta quedan las cifras (motivo, decisión y fechas, para el informe de
   * transparencia) y se va todo lo que dice de quién eran. Las pruebas de las denuncias siguen su
   * propio plazo (`holding`): borrar la cuenta no sirve para librarse de una. Sus casos abiertos se cierran sin
   * decisión: ya no hay a quién aplicarla, y se le dice a quien avisó por correo.
   */
  async purgeAccount(accountId: string): Promise<void> {
    const closed = await this.ctx.db.transaction(async (tx) => {
      const own = tx.select({ id: cases.id }).from(cases).where(eq(cases.accountId, accountId));
      const onOwn = tx
        .select({ id: decisions.id })
        .from(decisions)
        .where(inArray(decisions.caseId, own));
      // El aviso repite la dirección del perfil o del contenido, y lo que se escribió de ella.
      await tx
        .update(notices)
        .set({ url: '', explanation: '' })
        .where(inArray(notices.caseId, own));
      const theirs = or(eq(appeals.accountId, accountId), inArray(appeals.decisionId, onOwn));
      await tx.delete(appeals).where(and(theirs, eq(appeals.status, 'abierta')));
      await tx
        .update(appeals)
        .set({ accountId: sql`gen_random_uuid()`, text: '', resolution: null })
        .where(theirs);
      await tx.update(decisions).set({ statement: '' }).where(inArray(decisions.caseId, own));
      await tx.delete(mediaChecks).where(eq(mediaChecks.accountId, accountId));
      await tx.update(reports).set({ reporterId: null }).where(eq(reports.reporterId, accountId));
      const open = await tx
        .update(cases)
        .set({ status: 'resuelto', closedAt: this.ctx.clock.now() })
        .where(and(eq(cases.accountId, accountId), eq(cases.status, 'abierto')))
        .returning({ id: cases.id });
      // En una denuncia a la cuenta, lo denunciado es la propia cuenta.
      await tx
        .update(cases)
        .set({ targetId: sql`gen_random_uuid()` })
        .where(eq(cases.targetId, accountId));
      await tx.update(cases).set({ accountId: null }).where(eq(cases.accountId, accountId));
      return open.map(({ id }) => id);
    });
    await this.replies.gone(closed);
  }

  /**
   * De estas denuncias de los pilares, por su id o por lo que se detectó solo, las que aún hacen
   * falta: su caso espera, tiene una reclamación abierta o no ha pasado el plazo desde que se cerró,
   * que es más largo si acabó en una medida (se puede reclamar).
   */
  async holding(refs: string[]): Promise<Set<string>> {
    if (!refs.length) return new Set();
    const asked = new Set<string | null>(refs);
    const rows = await this.ctx.db
      .select({ caseId: cases.id, sourceId: reports.sourceId, targetId: cases.targetId })
      .from(cases)
      .leftJoin(reports, eq(reports.caseId, cases.id))
      .where(or(inArray(reports.sourceId, refs), inArray(cases.targetId, refs)));
    const over = await this.over(
      inArray(
        cases.id,
        rows.map(({ caseId }) => caseId),
      ),
    );
    return new Set(
      rows
        .filter(({ caseId }) => !over.has(caseId))
        .flatMap(({ sourceId, targetId }) => [sourceId, targetId])
        .filter((ref): ref is string => asked.has(ref)),
    );
  }

  /** De los casos que cumplen `where`, los que ya no necesitan sus pruebas. */
  private async over(where: SQL | undefined): Promise<Set<string>> {
    const { db } = this.ctx;
    const claimed = db
      .select({ id: decisions.caseId })
      .from(decisions)
      .innerJoin(appeals, eq(appeals.decisionId, decisions.id))
      .where(eq(appeals.status, 'abierta'));
    const closed = await db
      .select({ id: cases.id, closedAt: cases.closedAt })
      .from(cases)
      .where(
        and(
          where,
          eq(cases.status, 'resuelto'),
          lt(cases.closedAt, this.daysAgo(EVIDENCE_DAYS)),
          notInArray(cases.id, claimed),
        ),
      );
    const measured = await decisionsInForce(
      db,
      inArray(
        cases.id,
        closed.map(({ id }) => id),
      ),
    );
    const sanctioned = new Set(
      measured.filter(({ action }) => action !== 'sin-infraccion').map(({ id }) => id),
    );
    const claimable = this.daysAgo(APPEAL_WINDOW_DAYS);
    return new Set(
      closed
        .filter(({ id, closedAt }) => !sanctioned.has(id) || closedAt! < claimable)
        .map(({ id }) => id),
    );
  }

  private daysAgo(days: number): Date {
    return new Date(this.ctx.clock.now().getTime() - days * DAY_MS);
  }

  /**
   * Nombre y correo de quien avisó sin cuenta, hasta que ya no cabe reclamar, y el texto denunciado,
   * con las demás pruebas. Antes, las contestaciones que no salieron.
   */
  async purgeExpired(): Promise<void> {
    await this.replies.retry();
    await this.ctx.db
      .delete(mediaChecks)
      .where(lt(mediaChecks.createdAt, this.daysAgo(MEDIA_CHECK_DAYS)));
    const closed = this.ctx.db
      .select({ id: cases.id })
      .from(cases)
      .where(
        and(eq(cases.status, 'resuelto'), lt(cases.closedAt, this.daysAgo(APPEAL_WINDOW_DAYS))),
      );
    await this.ctx.db
      .update(notices)
      .set({ name: null, email: null })
      .where(
        and(inArray(notices.caseId, closed), or(isNotNull(notices.name), isNotNull(notices.email))),
      );
    const quoted = this.ctx.db
      .select({ id: reports.caseId })
      .from(reports)
      .where(isNotNull(reports.quote));
    const over = await this.over(inArray(cases.id, quoted));
    await this.ctx.db
      .update(reports)
      .set({ quote: null })
      .where(and(inArray(reports.caseId, [...over]), isNotNull(reports.quote)));
  }
}
