import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { eq, getTableName } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { CitasContext } from './context';
import type { ProfileService } from './profiles';
import type { SafetyService } from './safety';
import * as s from './schema';

/** Tablas con datos de la cuenta, aparte del perfil, y la columna que dice de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  media: [s.media, s.media.ownerId],
  likes: [s.likes, s.likes.likerId],
  passes: [s.passes, s.passes.passerId],
  hidden: [s.hidden, s.hidden.ownerId],
  plan: [s.plans, s.plans.accountId],
};

export const CITAS_COPY: CopyCoverage = {
  included: [
    ...Object.values(OWN).map(([table]) => getTableName(table)),
    'profiles',
    'preferences',
    'reports',
  ],
  omitted: {},
};

/** Todo lo de una cuenta en Citas para la copia de sus datos (NUC-17, RGPD art. 15 y 20). */
export async function exportCitasAccount(
  ctx: CitasContext,
  profiles: ProfileService,
  safety: SafetyService,
  accountId: string,
) {
  const [{ profile, preferences, visibility }, row] = await Promise.all([
    profiles.status(accountId),
    profiles.row(accountId),
  ]);
  return {
    profile,
    // Lo cifrado, abierto: a quién quiere ver y lo que contó en sus denuncias.
    preferences: row && preferences,
    privacy: row && {
      ...visibility,
      location: row.lat === null ? null : { lat: row.lat, lon: row.lon },
      sensitiveConsent: { at: row.consentedAt, version: row.consentVersion },
    },
    reports: await safety.mine(accountId),
    ...(await collectExport(OWN, ([table, owner]) =>
      ctx.db.select().from(table).where(eq(owner, accountId)),
    )),
  };
}
