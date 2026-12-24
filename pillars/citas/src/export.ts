import { collectExport } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { CitasContext } from './context';
import type { EvidenceService } from './evidence';
import type { PreferencesService } from './preferences';
import type { ProfileService } from './profiles';
import * as s from './schema';

/** Tablas con datos de la cuenta sin cifrar ni datos de otras personas, y su columna de dueño. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  likes: [s.likes, s.likes.likerId],
  passes: [s.passes, s.passes.passerId],
  plan: [s.plans, s.plans.accountId],
  superlikes: [s.superlikeUses, s.superlikeUses.accountId],
};

interface Services {
  profiles: ProfileService;
  preferences: PreferencesService;
  evidence: EvidenceService;
}

/**
 * Todo lo de una cuenta en Citas para la copia de sus datos (NUC-17, RGPD art. 15 y 20), legible: lo
 * que se guarda cifrado sale abierto. De los contactos ocultos solo va cuántos son, porque decir
 * cuáles revelaría qué teléfonos de la agenda usan LUMEN.
 */
export async function exportCitasAccount(
  ctx: CitasContext,
  { profiles, preferences, evidence }: Services,
  accountId: string,
) {
  const [{ profile }, row, media, hidden, stored] = await Promise.all([
    profiles.status(accountId),
    profiles.row(accountId),
    ctx.db.select().from(s.media).where(eq(s.media.ownerId, accountId)),
    ctx.db.select().from(s.hidden).where(eq(s.hidden.ownerId, accountId)),
    preferences.stored(accountId),
  ]);
  const rows: Record<string, Record<string, unknown>[]> = {
    settings: row
      ? [
          {
            lat: row.lat,
            lon: row.lon,
            paused: row.paused,
            incognito: row.incognito,
            consentedAt: row.consentedAt,
            consentVersion: row.consentVersion,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            removedAt: row.removedAt,
          },
        ]
      : [],
    preferences: stored ? [{ ...stored }] : [],
    media: media.map(({ id, kind, bytes, durationMs, createdAt }) => ({
      id,
      kind,
      bytes,
      durationMs,
      createdAt,
    })),
    hidden: hidden
      .filter((h) => h.source === 'persona')
      .map(({ hiddenId, createdAt }) => ({ hiddenId, createdAt })),
    hiddenContacts: [{ count: hidden.filter((h) => h.source === 'contacto').length }],
    reports: await evidence.by(accountId),
  };
  return {
    profile,
    ...rows,
    ...(await collectExport(OWN, ([table, owner]) =>
      ctx.db.select().from(table).where(eq(owner, accountId)),
    )),
  };
}
