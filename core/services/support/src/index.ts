import type { SupportContext } from './context';
import { SupportService } from './support';

export * from './context';
export { supportRef, type QueuedCase } from './support';
export * as supportSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `support`. */
export const SUPPORT_MIGRATIONS = `${__dirname}/../drizzle`;

export function createSupport(ctx: SupportContext) {
  const service = new SupportService(ctx);
  return { cases: service, center: service.center() };
}

export type Support = ReturnType<typeof createSupport>;
