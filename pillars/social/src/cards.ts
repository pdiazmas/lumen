import type { PublicProfile, SocialCard } from '@lumen/contracts';
import { inArray } from 'drizzle-orm';
import type { SocialContext } from './context';
import { profiles } from './schema';

/** Añade a cada perfil público su foto de perfil de Social (SOC-01). */
export async function withPhotos(
  ctx: SocialContext,
  people: PublicProfile[],
): Promise<SocialCard[]> {
  if (!people.length) return [];
  const photos = await ctx.db
    .select({ id: profiles.accountId, photo: profiles.photoMediaId })
    .from(profiles)
    .where(
      inArray(
        profiles.accountId,
        people.map((p) => p.accountId),
      ),
    );
  const photoOf = new Map(photos.map((p) => [p.id, p.photo]));
  return people.map((p) => ({ ...p, photo: photoOf.get(p.accountId) ?? null }));
}

/** Cuentas activas, y siempre la de quien mira, tal como se ven en Social: perfil público y foto. */
export async function socialCards(
  ctx: SocialContext,
  ids: string[],
  viewerId?: string,
): Promise<SocialCard[]> {
  return withPhotos(ctx, await ctx.identity.profiles(ids, viewerId));
}
