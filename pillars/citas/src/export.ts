import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { and, eq, getTableName, isNotNull } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { CitasContext } from './context';
import type { EvidenceService } from './evidence';
import type { PreferencesService } from './preferences';
import { mediaInUse, type ProfileService } from './profiles';
import * as s from './schema';

/** Tablas con datos de la cuenta sin cifrar ni datos de otras personas, y su columna de dueño. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  plan: [s.plans, s.plans.accountId],
  superlikes: [s.superlikeUses, s.superlikeUses.accountId],
  likesToday: [s.likeUses, s.likeUses.accountId],
};

export const CITAS_COPY: CopyCoverage = {
  included: [
    ...Object.values(OWN).map(([table]) => getTableName(table)),
    'profiles',
    'preferences',
    'media',
    'hidden',
    'likes',
    'passes',
    'reports',
    'removals',
  ],
  omitted: {
    traces:
      'La edad y el género de un perfil borrado hace menos de 30 días, y separaciones de una cuenta que ya no existe: dirían quién la denunció.',
    ended_matches:
      'Con quién dejó de haber match: diría quién lo deshizo, denunció o borró su perfil.',
  },
};

interface Services {
  profiles: ProfileService;
  preferences: PreferencesService;
  evidence: EvidenceService;
}

/**
 * Todo lo de una cuenta en Citas para la copia de sus datos (NUC-17, RGPD art. 15 y 20), legible: lo
 * que se guarda cifrado sale abierto. De los contactos ocultos solo va cuántos son, porque decir
 * cuáles revelaría qué teléfonos de la agenda usan LUMEN. A quién dio like, pasó o denunció sale con el
 * id de su perfil, como en Citas: con el de la cuenta se llegaría a su Social.
 */
export async function exportCitasAccount(
  ctx: CitasContext,
  { profiles, preferences, evidence }: Services,
  accountId: string,
) {
  const [{ profile }, row, media, hidden, passes, stored] = await Promise.all([
    profiles.status(accountId),
    profiles.row(accountId),
    ctx.db.select().from(s.media).where(eq(s.media.ownerId, accountId)),
    ctx.db.select().from(s.hidden).where(eq(s.hidden.ownerId, accountId)),
    // Solo lo que descartó ella: una separación diría quién la ha denunciado.
    ctx.db
      .select()
      .from(s.passes)
      .where(and(eq(s.passes.passerId, accountId), isNotNull(s.passes.passedAt))),
    preferences.stored(accountId),
  ]);
  const used = new Set(row ? mediaInUse(row) : []);
  // Una foto quitada que sigue guardada lo está por una denuncia: eso no se dice.
  const visible = media.filter(
    ({ id, heldUntil, removingAt }) => used.has(id) || (!heldUntil && !removingAt),
  );
  const likes = await ctx.db.select().from(s.likes).where(eq(s.likes.likerId, accountId));
  const reports = await evidence.by(accountId);
  const profileIds = await profiles.idsOf(
    [...likes, ...passes, ...reports].flatMap((r) => r.targetId ?? []),
  );
  const anonymous = <T extends { targetId: string | null }>({ targetId, ...row }: T) => ({
    ...row,
    targetId: (targetId && profileIds.get(targetId)) ?? null,
  });
  const rows: Record<string, Record<string, unknown>[]> = {
    settings: row
      ? [
          {
            lat: row.lat,
            lon: row.lon,
            shownLat: row.shownLat,
            shownLon: row.shownLon,
            shownAt: row.shownAt,
            genderChangedAt: row.genderChangedAt,
            paused: row.paused,
            incognito: row.incognito,
            consentedAt: row.consentedAt,
            consentVersion: row.consentVersion,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            seenOn: row.seenOn,
            removedAt: row.removedAt,
          },
        ]
      : [],
    preferences: stored ? [{ ...stored }] : [],
    media: visible.map(({ id, kind, bytes, durationMs, createdAt }) => ({
      id,
      kind,
      bytes,
      durationMs,
      createdAt,
    })),
    hidden: hidden
      .filter((h) => h.source === 'persona')
      .map(({ hiddenId, createdAt }) => ({ hiddenId, createdAt })),
    likes: likes.map(({ likerId: _, ...like }) => anonymous(like)),
    passes: passes.map(({ targetId, passedAt }) => anonymous({ targetId, createdAt: passedAt })),
    hiddenContacts: [{ count: hidden.filter((h) => h.source === 'contacto').length }],
    reports: reports.map(anonymous),
  };
  return {
    profile,
    ...rows,
    ...(await collectExport(OWN, ([table, owner]) =>
      ctx.db.select().from(table).where(eq(owner, accountId)),
    )),
  };
}
