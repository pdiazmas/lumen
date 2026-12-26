import type { DatingReport } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import type { CitasMediaService } from './media';
import { likes, reports, type ReportEvidence } from './schema';
import { sealJson, unsealJson } from './sealing';

/** Lo que una persona denunciada quita de su perfil se guarda este tiempo para poder revisarlo. */
const HOLD_MS = 30 * 24 * 3600_000;
const purpose = (reportId: string) => `citas.report:${reportId}`;

type ReportRow = typeof reports.$inferSelect;

/** Denuncias guardadas con sus pruebas cifradas (CIT-24, TRV-22). */
export class EvidenceService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly media: CitasMediaService,
  ) {}

  /** Antes de separar a las dos personas: el like que se denuncia aún existe. */
  async store(
    db: CitasDb,
    reporterId: string,
    { targetId, reason, details, messages }: DatingReport,
    profile: ReportEvidence['profile'],
  ): Promise<string> {
    const id = uuidv7();
    const now = this.ctx.clock.now();
    const [like] = await db
      .select({ text: likes.comment, sentAt: likes.createdAt })
      .from(likes)
      .where(and(eq(likes.likerId, targetId), eq(likes.targetId, reporterId)));
    const comment = like?.text ? { text: like.text, sentAt: like.sentAt.toISOString() } : undefined;
    const evidence: ReportEvidence = { details, messages, profile, comment };
    await this.media.hold(db, profile?.mediaIds ?? [], new Date(now.getTime() + HOLD_MS));
    await db.insert(reports).values({
      id,
      reporterId,
      targetId,
      reason,
      evidence: sealJson(this.ctx.keys.field, purpose(id), evidence),
      createdAt: now,
    });
    return id;
  }

  /**
   * Pruebas de un caso: las de sus denuncias y las de otras que esas mismas personas hayan puesto
   * después contra la misma cuenta. Una denuncia que ya no existe (su autora borró la cuenta) se
   * salta: no deja el caso sin abrir.
   */
  async ofCase(targetId: string, reportIds: string[]): Promise<ReportEvidence[]> {
    if (!reportIds.length) return [];
    const reporters = this.ctx.db
      .select({ id: reports.reporterId })
      .from(reports)
      .where(inArray(reports.id, reportIds));
    const rows = await this.ctx.db
      .select()
      .from(reports)
      .where(and(eq(reports.targetId, targetId), inArray(reports.reporterId, reporters)))
      .orderBy(reports.createdAt);
    return rows.map((row) => this.open(row));
  }

  /** A quién ha denunciado una persona. */
  async reportedBy(reporterId: string): Promise<Set<string>> {
    const rows = await this.ctx.db
      .selectDistinct({ id: reports.targetId })
      .from(reports)
      .where(eq(reports.reporterId, reporterId));
    return new Set(rows.map(({ id }) => id));
  }

  /** Denuncias que ha hecho una persona, abiertas, para la copia de sus datos. */
  async by(reporterId: string) {
    const rows = await this.ctx.db.select().from(reports).where(eq(reports.reporterId, reporterId));
    return rows.map((row) => {
      const { id, targetId, reason, createdAt } = row;
      const { details, messages } = this.open(row);
      return { id, targetId, reason, details, messages, createdAt };
    });
  }

  /** Al borrar la cuenta se borran las denuncias que hizo y, como sus casos, las que recibió. */
  async purge(accountId: string): Promise<void> {
    await this.ctx.db
      .delete(reports)
      .where(or(eq(reports.reporterId, accountId), eq(reports.targetId, accountId)));
  }

  private open(row: ReportRow): ReportEvidence {
    return unsealJson<ReportEvidence>(this.ctx.keys.field, purpose(row.id), row.evidence);
  }
}
