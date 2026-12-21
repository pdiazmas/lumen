import { collectExport } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { CitasContext } from './context';
import type { ProfileService } from './profiles';
import * as s from './schema';

/** Tablas con datos de la cuenta, aparte del perfil, y la columna que dice de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  media: [s.media, s.media.ownerId],
  preferences: [s.preferences, s.preferences.accountId],
  likes: [s.likes, s.likes.likerId],
  passes: [s.passes, s.passes.passerId],
  hidden: [s.hidden, s.hidden.ownerId],
  plan: [s.plans, s.plans.accountId],
  reports: [s.reports, s.reports.reporterId],
};

/** Todo lo de una cuenta en Citas para la copia de sus datos (NUC-17, RGPD art. 15 y 20). */
export async function exportCitasAccount(
  ctx: CitasContext,
  profiles: ProfileService,
  accountId: string,
) {
  const { profile } = await profiles.status(accountId);
  return {
    profile,
    ...(await collectExport(OWN, ([table, owner]) =>
      ctx.db.select().from(table).where(eq(owner, accountId)),
    )),
  };
}
