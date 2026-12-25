import type { DecisionAction } from '@lumen/contracts';
import { and, count, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { caseRef } from './cases';
import type { ModerationContext } from './context';
import { cases, notices } from './schema';

const DAY_MS = 86_400_000;
/**
 * Acuses al día por dirección y en total. El formulario es público y la dirección la escribe quien
 * avisa: sin tope serviría para llenar el correo de otra persona y gastar el cupo de los códigos.
 */
const RECEIPTS_PER_ADDRESS = 3;
const RECEIPTS_PER_DAY = 50;

/** Lo que se contesta por correo a quien avisa de contenido ilegal (DSA art. 16.4 y 16.5). */
export class ReplyService {
  constructor(private readonly ctx: ModerationContext) {}

  /** Acuse de recibo, con el número para volver a preguntar. */
  async received(noticeId: string): Promise<void> {
    const [row] = await this.ctx.db
      .select({ notice: notices, seq: cases.seq })
      .from(notices)
      .innerJoin(cases, eq(cases.id, notices.caseId))
      .where(eq(notices.id, noticeId));
    if (!row?.notice.email) return;
    const { email, language } = row.notice;
    const since = new Date(this.ctx.clock.now().getTime() - DAY_MS);
    const [today] = await this.ctx.db
      .select({
        total: count(),
        same: sql<number>`count(*) filter (where lower(${notices.email}) = lower(${email}))::int`,
      })
      .from(notices)
      .where(and(isNotNull(notices.email), gt(notices.createdAt, since)));
    if (today!.same > RECEIPTS_PER_ADDRESS || today!.total > RECEIPTS_PER_DAY) return;
    await this.write(email, language, 'notice_received', { ref: caseRef(row.seq) });
  }

  /** La decisión, sin los motivos: pueden llevar datos de la persona afectada. */
  async decided(caseId: string, action: DecisionAction): Promise<void> {
    const rows = await this.ctx.db
      .select({ email: notices.email, language: notices.language, seq: cases.seq })
      .from(notices)
      .innerJoin(cases, eq(cases.id, notices.caseId))
      .where(and(eq(notices.caseId, caseId), isNotNull(notices.email)));
    const template = action === 'sin-infraccion' ? 'notice_dismissed' : 'notice_upheld';
    for (const { email, language, seq } of rows)
      await this.write(email!, language, template, { ref: caseRef(seq) });
  }

  /** Un correo que no sale no deshace el aviso ni la decisión: quien envía lo deja en el registro. */
  private async write(
    address: string,
    language: (typeof notices.$inferSelect)['language'],
    template: string,
    vars: Record<string, string>,
  ) {
    await this.ctx.sender
      .send({ channel: 'email', address, language: language ?? undefined }, template, vars)
      .catch(() => undefined);
  }
}
