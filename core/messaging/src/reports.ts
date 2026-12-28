import {
  EVIDENCE_DAYS,
  LumenError,
  type CaseEvidence,
  type EvidenceHold,
  type ModerationEnforcer,
  type ReportRequest,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, desc, eq, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { MessagingContext } from './context';
import { reports } from './schema';

/**
 * Denuncias desde el chat (MSG-40): se guardan para la cola de moderación. Los chats no se pueden
 * retirar (el servidor no los tiene): solo se enseñan los mensajes que adjuntó quien denunció.
 */
export class ReportService implements ModerationEnforcer {
  constructor(private readonly ctx: MessagingContext) {}

  async create(reporterId: string, request: ReportRequest): Promise<string> {
    if (request.accountId === reporterId) throw new LumenError('VALIDATION_FAILED');
    const id = uuidv7();
    await this.ctx.db.insert(reports).values({
      id,
      reporterId,
      reportedId: request.accountId,
      reason: request.reason,
      evidence: request.messages,
      createdAt: this.ctx.clock.now(),
    });
    return id;
  }

  /** Denuncias contra una cuenta, la más reciente primero (para moderación). */
  against(accountId: string): Promise<(typeof reports.$inferSelect)[]> {
    return this.ctx.db
      .select()
      .from(reports)
      .where(eq(reports.reportedId, accountId))
      .orderBy(desc(reports.createdAt));
  }

  /** Baja de una de las dos: se deja de saber quién era, y los mensajes esperan a su plazo. */
  async purge(accountId: string): Promise<void> {
    const { db } = this.ctx;
    await db.update(reports).set({ reporterId: null }).where(eq(reports.reporterId, accountId));
    await db.update(reports).set({ reportedId: null }).where(eq(reports.reportedId, accountId));
  }

  /** Borra los mensajes que ya no hacen falta y las denuncias de quien se fue. */
  async purgeExpired(holding: EvidenceHold): Promise<void> {
    const { db, clock } = this.ctx;
    const gone = or(isNull(reports.reporterId), isNull(reports.reportedId));
    const old = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          lt(reports.createdAt, new Date(clock.now().getTime() - EVIDENCE_DAYS * 86_400_000)),
          or(gone, ne(reports.evidence, sql`'[]'::jsonb`)),
        ),
      );
    const held = await holding(old.map(({ id }) => id));
    const over = inArray(
      reports.id,
      old.map(({ id }) => id).filter((id) => !held.has(id)),
    );
    await db.delete(reports).where(and(over, gone));
    await db.update(reports).set({ evidence: [] }).where(over);
  }

  /** Mensajes adjuntos de estas denuncias, para el equipo de moderación (TRV-22). */
  async evidence(_target: unknown, _accountId: string, sourceIds: string[]): Promise<CaseEvidence> {
    if (sourceIds.length === 0) return { text: null, mediaIds: [], messages: [], told: [] };
    const rows = await this.ctx.db
      .select({ evidence: reports.evidence })
      .from(reports)
      .where(inArray(reports.id, sourceIds))
      .orderBy(asc(reports.createdAt));
    return { text: null, mediaIds: [], messages: rows.flatMap((r) => r.evidence), told: [] };
  }
}
