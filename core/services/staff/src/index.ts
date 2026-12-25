import { AuditService } from './audit';
import type { StaffContext } from './context';
import { GrantService } from './grants';
import { SecurityKeyService } from './keys';
import { OutageService } from './outages';
import { PauseService } from './pauses';
import { ProposalService } from './proposals';
import { StaffSessionService } from './sessions';
import { TeamService } from './team';

export * from './context';
export { assertPermission, type StaffPrincipal } from './sessions';
export type { AuditInput } from './audit';
export * as staffSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `staff`. */
export const STAFF_MIGRATIONS = `${__dirname}/../drizzle`;

export function createStaff(ctx: StaffContext) {
  const audit = new AuditService(ctx);
  const grants = new GrantService(ctx, audit);
  const proposals = new ProposalService(ctx);
  return {
    audit,
    keys: new SecurityKeyService(ctx, audit),
    sessions: new StaffSessionService(ctx, audit),
    grants,
    proposals,
    team: new TeamService(ctx, audit),
    pauses: new PauseService(ctx, audit),
    outages: new OutageService(ctx),
    /** Al borrar una cuenta se va lo que se pidió o propuso sobre ella; el registro la seudonimiza. */
    purgeAccount: async (accountId: string) => {
      await grants.purgeAccount(accountId);
      await proposals.purgeAccount(accountId);
    },
  };
}

export type Staff = ReturnType<typeof createStaff>;
