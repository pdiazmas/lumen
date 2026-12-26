import type { PublicProfile, SocialCard } from '@lumen/contracts';
import { inArray } from 'drizzle-orm';
import type { SocialContext } from './context';
import { profiles } from './schema';

/** Caras que se enseñan en un aviso de varias personas; de las demás se dice cuántas son. */
export const ACTORS_MAX = 3;

/** Solo lo público de una tarjeta, para respuestas que no llevan la foto. */
export const toPublic = ({
  accountId,
  username,
  displayName,
  verified,
}: PublicProfile): PublicProfile => ({ accountId, username, displayName, verified });

/** Añade a cada perfil su foto de Social y quita la insignia si su dueña la esconde (SOC-01). */
export async function withPhotos(
  ctx: SocialContext,
  people: PublicProfile[],
): Promise<SocialCard[]> {
  if (!people.length) return [];
  const rows = await ctx.db
    .select({
      id: profiles.accountId,
      photo: profiles.photoMediaId,
      showVerified: profiles.showVerified,
    })
    .from(profiles)
    .where(
      inArray(
        profiles.accountId,
        people.map((p) => p.accountId),
      ),
    );
  const settingsOf = new Map(rows.map((row) => [row.id, row]));
  return people.map((person) => {
    const settings = settingsOf.get(person.accountId);
    return {
      ...person,
      verified: person.verified && (settings?.showVerified ?? true),
      photo: settings?.photo ?? null,
    };
  });
}

/** Cuentas activas, y siempre la de quien mira, tal como se ven en Social: perfil público y foto. */
export async function socialCards(
  ctx: SocialContext,
  ids: string[],
  viewerId?: string,
): Promise<SocialCard[]> {
  return withPhotos(ctx, await ctx.identity.profiles(ids, viewerId));
}
