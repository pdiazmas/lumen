import { LumenError, type ReportRequest } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { desc, eq } from 'drizzle-orm';
import type { MessagingContext } from './context';
import { reports } from './schema';

/** Denuncias desde el chat (MSG-40): se guardan para la cola de moderación. */
export class ReportService {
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
}
