import { CaseService } from './cases';
import type { ModerationContext } from './context';
import { DecisionService } from './decisions';
import { IntakeService } from './intake';
import { MineService } from './mine';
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
  return {
    intake: new IntakeService(ctx),
    cases,
    decisions: new DecisionService(ctx, cases),
    mine,
    retention: new RetentionService(ctx),
    transparency: new TransparencyService(ctx),
    center: mine.center(),
  };
}

export type Moderation = ReturnType<typeof createModeration>;
