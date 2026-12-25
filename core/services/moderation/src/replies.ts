import type { DecisionAction } from '@lumen/contracts';
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { caseRef } from './cases';
import type { ModerationContext } from './context';
import { cases, decisions, notices } from './schema';

const DAY_MS = 86_400_000;
/**
 * Correos al día por dirección, y acuses en total. El formulario es público y la dirección la
 * escribe quien avisa: sin tope serviría para llenar el correo de otra persona y gastar el cupo de
 * los códigos.
 */
const RECEIPTS_PER_ADDRESS = 3;
const RECEIPTS_PER_DAY = 50;
const DECISIONS_PER_ADDRESS = 10;
/** Lo que se insiste con una contestación que no salió. */
const RETRY_DAYS = 7;

const address = sql<string>`lower(${notices.email})`;

const PENDING = isNull(notices.answeredAt);

const templateOf = (action: DecisionAction) =>
  action === 'sin-infraccion' ? 'notice_dismissed' : 'notice_upheld';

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
    await this.answer([caseId], templateOf(action));
  }

  /** Vuelve a mandar las contestaciones que no salieron: decirlas es obligatorio (VIG-05). */
  async retry(): Promise<void> {
    const since = new Date(this.ctx.clock.now().getTime() - RETRY_DAYS * DAY_MS);
    const waiting = await this.ctx.db
      .selectDistinctOn([cases.id], { id: cases.id, action: decisions.action })
      .from(cases)
      .innerJoin(notices, eq(notices.caseId, cases.id))
      .leftJoin(decisions, eq(decisions.caseId, cases.id))
      .where(
        and(
          eq(cases.status, 'resuelto'),
          gt(cases.closedAt, since),
          isNotNull(notices.email),
          PENDING,
        ),
      )
      .orderBy(cases.id, desc(decisions.decidedAt));
    for (const { id, action } of waiting)
      await this.answer([id], action ? templateOf(action) : 'notice_gone', PENDING);
  }

  /** La cuenta avisada ha borrado lo suyo antes de que se decidiera. */
  async gone(caseIds: string[]): Promise<void> {
    if (caseIds.length > 0) await this.answer(caseIds, 'notice_gone');
  }

  /**
   * Un correo por dirección y número de aviso, aunque haya avisado varias veces de lo mismo. Lo que
   * no sale, o pasa del tope de hoy, queda pendiente para `retry` (RES-09).
   */
  private async answer(caseIds: string[], template: string, which?: SQL): Promise<void> {
    const { db, clock } = this.ctx;
    const rows = await db
      .select({
        id: notices.id,
        email: sql<string>`${notices.email}`,
        language: notices.language,
        ref: sql<number>`coalesce(${notices.ref}, ${cases.seq})`,
        lately: sql<number>`(select count(distinct other.ref) from ${notices} other where lower(other.email) = ${address} and other.answered_at > ${this.dayAgo().toISOString()}::timestamptz)::int`,
      })
      .from(notices)
      .innerJoin(cases, eq(cases.id, notices.caseId))
      .where(and(inArray(notices.caseId, caseIds), isNotNull(notices.email), which));
    const letters = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = `${row.email.toLowerCase()} ${row.ref}`;
      letters.set(key, [...(letters.get(key) ?? []), row]);
    }
    const answeredAt = (at: Date | null, ids: string[]) =>
      db.update(notices).set({ answeredAt: at }).where(inArray(notices.id, ids));
    await answeredAt(
      clock.now(),
      rows.map((row) => row.id),
    );
    const today = new Map<string, number>();
    const pending = await Promise.all(
      [...letters.values()].map(async (same) => {
        const { email, language, ref, lately } = same[0]!;
        const n = (today.get(email.toLowerCase()) ?? lately) + 1;
        today.set(email.toLowerCase(), n);
        const sent =
          n <= DECISIONS_PER_ADDRESS && (await this.write(email, language, template, ref));
        return sent ? [] : same.map((row) => row.id);
      }),
    );
    await answeredAt(null, pending.flat());
  }

  private dayAgo() {
    return new Date(this.ctx.clock.now().getTime() - DAY_MS);
  }

  /** Si ha salido. Que no salga no deshace el aviso ni la decisión: queda en el registro. */
  private async write(
    to: string,
    language: (typeof notices.$inferSelect)['language'],
    template: string,
    ref: number,
  ): Promise<boolean> {
    return this.ctx.sender
      .send({ channel: 'email', address: to, language: language ?? undefined }, template, {
        ref: caseRef(ref),
      })
      .then(
        () => true,
        () => false,
      );
  }
}
