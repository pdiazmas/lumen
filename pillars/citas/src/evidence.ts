import { EVIDENCE_DAYS, type DatingReport, type EvidenceHold } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, inArray, isNotNull, isNull, lt, not, or } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import type { CitasMediaService } from './media';
import { likes, reports, type ReportEvidence } from './schema';
import { sealJson, unsealJson } from './sealing';

const DAY_MS = 24 * 3600_000;
/** Lo que una persona denunciada quita de su perfil espera como la denuncia, y un día de margen. */
const HOLD_MS = (EVIDENCE_DAYS + 1) * DAY_MS;
const purpose = (reportId: string) => `citas.report:${reportId}`;

/** Lo guardado por la revisión automática: nadie lo denunció, así que consta como de su autora. */
const automatic = eq(reports.reporterId, reports.targetId);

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
    { profile, declared }: Pick<ReportEvidence, 'profile' | 'declared'>,
  ): Promise<string> {
    const id = uuidv7();
    const now = this.ctx.clock.now();
    const [like] = await db
      .select({ text: likes.comment, sentAt: likes.createdAt })
      .from(likes)
      .where(and(eq(likes.likerId, targetId), eq(likes.targetId, reporterId)));
    const comment = like?.text ? { text: like.text, sentAt: like.sentAt.toISOString() } : undefined;
    const evidence: ReportEvidence = { details, messages, profile, declared, comment };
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
   * Lo que ha abierto un caso solo, el mensaje de un like o el perfil: quien lo revisa tiene que poder
   * leerlo, aunque se borre o se cambie después (TRV-07).
   */
  async flag(accountId: string, what: 'like' | 'perfil', text: string): Promise<void> {
    const id = uuidv7();
    const createdAt = this.ctx.clock.now();
    const evidence: ReportEvidence = {
      details: null,
      messages: [],
      ...(what === 'like'
        ? { comment: { text, sentAt: createdAt.toISOString() } }
        : { profile: { text, mediaIds: [] } }),
    };
    await this.ctx.db.insert(reports).values({
      id,
      reporterId: accountId,
      targetId: accountId,
      reason: 'mensajes',
      evidence: sealJson(this.ctx.keys.field, purpose(id), evidence),
      createdAt,
    });
  }

  /**
   * Pruebas de un caso: las de sus denuncias y las de otras que esas mismas personas hayan puesto
   * después contra la misma cuenta. Una denuncia que ya no existe (su autora borró la cuenta) se
   * salta: no deja el caso sin abrir. También lo que hizo saltar la revisión automática (`flag`).
   */
  async ofCase(targetId: string, reportIds: string[]): Promise<ReportEvidence[]> {
    const reporters = this.ctx.db
      .select({ id: reports.reporterId })
      .from(reports)
      .where(inArray(reports.id, reportIds));
    const rows = await this.ctx.db
      .select()
      .from(reports)
      .where(
        or(
          inArray(reports.id, reportIds),
          and(
            eq(reports.targetId, targetId),
            or(inArray(reports.reporterId, reporters), automatic),
          ),
        ),
      )
      .orderBy(reports.createdAt);
    return rows.map((row) => this.open(row));
  }

  /** A quién ha denunciado una persona. */
  async reportedBy(reporterId: string): Promise<Set<string>> {
    const rows = await this.ctx.db
      .selectDistinct({ id: reports.targetId })
      .from(reports)
      .where(and(eq(reports.reporterId, reporterId), isNotNull(reports.targetId)));
    return new Set(rows.map(({ id }) => id!));
  }

  /** Denuncias que ha hecho una persona, abiertas, para la copia de sus datos. */
  async by(reporterId: string) {
    const rows = await this.ctx.db
      .select()
      .from(reports)
      .where(and(eq(reports.reporterId, reporterId), not(automatic)));
    return rows.map((row) => {
      const { id, targetId, reason, createdAt } = row;
      const { details, messages } = this.open(row);
      return { id, targetId, reason, details, messages, createdAt };
    });
  }

  /** Baja de una de las dos: se deja de saber quién era, y las pruebas esperan a su plazo. */
  async purge(accountId: string): Promise<void> {
    const { db } = this.ctx;
    await db.delete(reports).where(and(eq(reports.targetId, accountId), automatic));
    await db.update(reports).set({ reporterId: null }).where(eq(reports.reporterId, accountId));
    await db.update(reports).set({ targetId: null }).where(eq(reports.targetId, accountId));
  }

  /**
   * Borra las pruebas que ya no hacen falta y las denuncias de quien se fue. Las demás denuncias
   * quedan sin ellas: separan a las dos personas. Lo que se detectó solo se busca por la cuenta.
   */
  async purgeExpired(holding: EvidenceHold): Promise<void> {
    const { db, clock } = this.ctx;
    const now = clock.now().getTime();
    const gone = or(isNull(reports.reporterId), isNull(reports.targetId));
    const old = await db
      .select()
      .from(reports)
      .where(
        and(
          lt(reports.createdAt, new Date(now - EVIDENCE_DAYS * DAY_MS)),
          or(gone, isNotNull(reports.evidence)),
        ),
      );
    const refOf = (row: ReportRow) =>
      row.reporterId && row.reporterId === row.targetId ? row.targetId : row.id;
    const held = await holding(old.map(refOf));
    const kept = old.filter((row) => held.has(refOf(row)));
    const mediaIds = kept.flatMap((row) => this.open(row).profile?.mediaIds ?? []);
    await this.media.hold(db, mediaIds, new Date(now + DAY_MS));
    const over = inArray(
      reports.id,
      old.filter((row) => !kept.includes(row)).map(({ id }) => id),
    );
    await db.delete(reports).where(and(over, or(gone, automatic)));
    await db.update(reports).set({ evidence: null }).where(over);
  }

  private open(row: ReportRow): ReportEvidence {
    if (row.evidence === null) return { details: null, messages: [] };
    return unsealJson<ReportEvidence>(this.ctx.keys.field, purpose(row.id), row.evidence);
  }
}
