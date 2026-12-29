import { CaseService } from './cases';
import type { ModerationContext } from './context';
import { DecisionService } from './decisions';
import { IntakeService } from './intake';
import { MediaScreening } from './media-screening';
import { MineService } from './mine';
import { ReplyService } from './replies';
import { RetentionService } from './retention';
import { TransparencyService } from './transparency';

export * from './context';
export { RuleClassifier } from './classifier';
export type { ReportedTarget, ReportInput } from './intake';
export * as moderationSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `moderation`. */
export const MODERATION_MIGRATIONS = `${__dirname}/../drizzle`;

export function createModeration(ctx: ModerationContext) {
  const cases = new CaseService(ctx);
  const mine = new MineService(ctx);
  const replies = new ReplyService(ctx);
  const intake = new IntakeService(ctx, replies);
  return {
    intake,
    media: new MediaScreening(ctx, intake),
    cases,
    decisions: new DecisionService(ctx, cases, replies),
    mine,
    retention: new RetentionService(ctx, replies),
    transparency: new TransparencyService(ctx),
    center: mine.center(),
  };
}

export type Moderation = ReturnType<typeof createModeration>;
