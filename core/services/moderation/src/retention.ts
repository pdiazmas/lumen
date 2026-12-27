import { APPEAL_WINDOW_DAYS } from '@lumen/contracts';
import { and, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { ModerationContext } from './context';
import type { ReplyService } from './replies';
import { appeals, cases, decisions, notices, reports } from './schema';

const DAY_MS = 86_400_000;

/** Lo que se borra al cerrar una cuenta y al pasar los plazos (docs/RETENCION.md). */
export class RetentionService {
  constructor(
    private readonly ctx: ModerationContext,
    private readonly replies: ReplyService,
  ) {}

  /**
   * Al borrar una cuenta quedan las cifras (motivo, decisión y fechas, para el informe de
   * transparencia) y se va todo lo que dice de quién eran. Sus casos abiertos se cierran sin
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
      await tx.update(reports).set({ quote: null }).where(inArray(reports.caseId, own));
      const theirs = or(eq(appeals.accountId, accountId), inArray(appeals.decisionId, onOwn));
      await tx.delete(appeals).where(and(theirs, eq(appeals.status, 'abierta')));
      await tx
        .update(appeals)
        .set({ accountId: sql`gen_random_uuid()`, text: '', resolution: null })
        .where(theirs);
      await tx.update(decisions).set({ statement: '' }).where(inArray(decisions.caseId, own));
      await tx
        .update(reports)
        .set({ reporterId: null, sourceId: null })
        .where(eq(reports.reporterId, accountId));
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
   * Nombre y correo de quien avisó sin cuenta y el texto denunciado: hasta que ya no cabe reclamar.
   * Antes, las contestaciones que no salieron.
   */
  async purgeExpired(): Promise<void> {
    await this.replies.retry();
    const before = new Date(this.ctx.clock.now().getTime() - APPEAL_WINDOW_DAYS * DAY_MS);
    const closed = this.ctx.db
      .select({ id: cases.id })
      .from(cases)
      .where(and(eq(cases.status, 'resuelto'), lt(cases.closedAt, before)));
    await this.ctx.db
      .update(notices)
      .set({ name: null, email: null })
      .where(
        and(inArray(notices.caseId, closed), or(isNotNull(notices.name), isNotNull(notices.email))),
      );
    await this.ctx.db
      .update(reports)
      .set({ quote: null })
      .where(and(inArray(reports.caseId, closed), isNotNull(reports.quote)));
  }
}
