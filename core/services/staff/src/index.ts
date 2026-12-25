import { AuditService } from './audit';
import type { StaffContext } from './context';
import { GrantService } from './grants';
import { SecurityKeyService } from './keys';
import { PauseService } from './pauses';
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
  return {
    audit,
    keys: new SecurityKeyService(ctx, audit),
    sessions: new StaffSessionService(ctx, audit),
    grants: new GrantService(ctx, audit),
    team: new TeamService(ctx, audit),
    pauses: new PauseService(ctx, audit),
  };
}

export type Staff = ReturnType<typeof createStaff>;
