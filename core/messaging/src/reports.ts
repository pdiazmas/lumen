import {
  LumenError,
  type CaseEvidence,
  type ModerationEnforcer,
  type ReportRequest,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { asc, desc, eq, inArray } from 'drizzle-orm';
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
