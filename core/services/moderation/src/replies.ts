import type { DecisionAction } from '@lumen/contracts';
import { and, count, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm';
import { caseRef } from './cases';
import type { ModerationContext } from './context';
import { cases, notices } from './schema';

const DAY_MS = 86_400_000;
/**
 * Correos al día por dirección, y acuses en total. El formulario es público y la dirección la
 * escribe quien avisa: sin tope serviría para llenar el correo de otra persona y gastar el cupo de
 * los códigos.
 */
const RECEIPTS_PER_ADDRESS = 3;
const RECEIPTS_PER_DAY = 50;
const DECISIONS_PER_ADDRESS = 10;

const address = sql<string>`lower(${notices.email})`;

/** Lo que se contesta por correo a quien avisa de contenido ilegal (DSA art. 16.4 y 16.5). */
export class ReplyService {
  constructor(private readonly ctx: ModerationContext) {}

  /** Acuse de recibo, con el número para volver a preguntar. */
  async received(noticeId: string): Promise<void> {
    const [notice] = await this.ctx.db.select().from(notices).where(eq(notices.id, noticeId));
    if (!notice?.email || notice.ref === null) return;
    const { email, language, ref } = notice;
    const [today] = await this.ctx.db
      .select({
        total: count(),
        same: sql<number>`count(*) filter (where ${address} = lower(${email}))::int`,
      })
      .from(notices)
      .where(and(isNotNull(notices.email), gt(notices.createdAt, this.dayAgo())));
    if (today!.same > RECEIPTS_PER_ADDRESS || today!.total > RECEIPTS_PER_DAY) return;
    await this.write(email, language, 'notice_received', ref);
  }

  /** La decisión, sin los motivos: pueden llevar datos de la persona afectada. */
  async decided(caseId: string, action: DecisionAction): Promise<void> {
    await this.answer([caseId], action === 'sin-infraccion' ? 'notice_dismissed' : 'notice_upheld');
  }

  /** La cuenta avisada ha borrado lo suyo antes de que se decidiera. */
  async gone(caseIds: string[]): Promise<void> {
    if (caseIds.length > 0) await this.answer(caseIds, 'notice_gone');
  }

  /** Un correo por dirección y número de aviso, aunque haya avisado varias veces de lo mismo. */
  private async answer(caseIds: string[], template: string): Promise<void> {
    const { db, clock } = this.ctx;
    const rows = await db
      .selectDistinctOn([address, notices.ref], {
        email: notices.email,
        language: notices.language,
        ref: sql<number>`coalesce(${notices.ref}, ${cases.seq})`,
        lately: sql<number>`(select count(distinct other.ref) from ${notices} other where lower(other.email) = ${address} and other.answered_at > ${this.dayAgo().toISOString()}::timestamptz)::int`,
      })
      .from(notices)
      .innerJoin(cases, eq(cases.id, notices.caseId))
      .where(and(inArray(notices.caseId, caseIds), isNotNull(notices.email)));
    await db
      .update(notices)
      .set({ answeredAt: clock.now() })
      .where(inArray(notices.caseId, caseIds));
    const sent = new Map<string, number>();
    const allowed = rows.filter(({ email, lately }) => {
      const key = email!.toLowerCase();
      const n = (sent.get(key) ?? lately) + 1;
      sent.set(key, n);
      return n <= DECISIONS_PER_ADDRESS;
    });
    await Promise.all(
      allowed.map(({ email, language, ref }) => this.write(email!, language, template, ref)),
    );
  }

  private dayAgo() {
    return new Date(this.ctx.clock.now().getTime() - DAY_MS);
  }

  /** Un correo que no sale no deshace el aviso ni la decisión: quien envía lo deja en el registro. */
  private async write(
    to: string,
    language: (typeof notices.$inferSelect)['language'],
    template: string,
    ref: number,
  ) {
    await this.ctx.sender
      .send({ channel: 'email', address: to, language: language ?? undefined }, template, {
        ref: caseRef(ref),
      })
      .catch(() => undefined);
  }
}
