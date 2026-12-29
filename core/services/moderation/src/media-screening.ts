import { LumenError, type Classification } from '@lumen/contracts';
import { and, asc, eq, isNull, lt, notInArray, sql } from 'drizzle-orm';
import { FLAG_THRESHOLD } from './classifier';
import type { ModerationContext } from './context';
import type { IntakeService, ReportedTarget } from './intake';
import { mediaChecks } from './schema';

/** Una imagen que falla tantas veces no se va a poder mirar: queda para las denuncias. */
const MAX_ATTEMPTS = 10;

type CheckRow = typeof mediaChecks.$inferSelect;

/**
 * Revisión automática de fotos y vídeos (TRV-07). Se apuntan al publicarlos y se miran después, para
 * no hacer esperar a quien publica; lo apuntado sobrevive a que el servidor se pare. Como con el
 * texto, solo abre un caso: nada se retira sin que lo decida una persona.
 */
export class MediaScreening {
  private running?: Promise<void>;

  constructor(
    private readonly ctx: ModerationContext,
    private readonly intake: IntakeService,
  ) {}

  /** Apunta lo que enseña ahora ese contenido, salvo lo que ya se miró. */
  async watch(target: ReportedTarget): Promise<void> {
    const enforcer = this.ctx.enforcers[target.origin];
    if (!this.ctx.mediaClassifier || !enforcer?.openEvidence) return;
    const { mediaIds } = await enforcer.evidence(target.target, target.targetId, []);
    if (!mediaIds.length) return;
    const createdAt = this.ctx.clock.now();
    await this.ctx.db
      .insert(mediaChecks)
      .values(mediaIds.map((mediaId) => ({ ...target, mediaId, createdAt })))
      .onConflictDoNothing();
  }

  /** Mira todo lo que espera. Si ya se está en ello, espera a que acabe. */
  run(): Promise<void> {
    return (this.running ??= this.drain().finally(() => {
      this.running = undefined;
    }));
  }

  private async drain(): Promise<void> {
    const tried: string[] = [];
    const errors: unknown[] = [];
    // Una consulta por imagen: lo que se publique mientras tanto también entra en esta pasada.
    for (let row = await this.take(tried); row; row = await this.take(tried)) {
      tried.push(row.mediaId);
      await this.check(row).catch((error: unknown) => errors.push(error));
    }
    if (errors.length) throw new AggregateError(errors, `${errors.length} imágenes sin revisar`);
  }

  /** La siguiente. El intento cuenta al empezar: la que tumbe el servidor no lo tumba siempre. */
  private async take(tried: string[]): Promise<CheckRow | undefined> {
    const { db } = this.ctx;
    const next = db
      .select({ id: mediaChecks.mediaId })
      .from(mediaChecks)
      .where(
        and(
          isNull(mediaChecks.checkedAt),
          lt(mediaChecks.attempts, MAX_ATTEMPTS),
          notInArray(mediaChecks.mediaId, tried),
        ),
      )
      .orderBy(asc(mediaChecks.createdAt))
      .limit(1);
    const [row] = await db
      .update(mediaChecks)
      .set({ attempts: sql`${mediaChecks.attempts} + 1` })
      .where(eq(mediaChecks.mediaId, next))
      .returning();
    return row;
  }

  private async check(row: CheckRow): Promise<void> {
    const { mediaId, origin, target, targetId, accountId } = row;
    const found = await this.classify(row);
    const [reason] = found?.reasons ?? [];
    if (found && reason && found.score >= FLAG_THRESHOLD)
      await this.intake.flag({ origin, target, targetId, accountId }, reason);
    await this.ctx.db
      .update(mediaChecks)
      .set({ checkedAt: this.ctx.clock.now() })
      .where(eq(mediaChecks.mediaId, mediaId));
  }

  /** `null` si ya no hay nada que mirar: se borró, o ese archivo no es una imagen. */
  private async classify({ origin, mediaId }: CheckRow): Promise<Classification | null> {
    const opening = this.ctx.enforcers[origin]?.openEvidence?.(mediaId);
    const media = await opening?.catch((error: unknown) => {
      if (error instanceof LumenError && error.code === 'NOT_FOUND') return null;
      throw error;
    });
    return (media && (await this.ctx.mediaClassifier?.classifyMedia(media))) ?? null;
  }
}
