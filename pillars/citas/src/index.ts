import type { ByteRange, DatingPreferences } from '@lumen/contracts';
import type { CitasContext } from './context';
import { CitasMediaService } from './media';
import { PreferencesService } from './preferences';
import { ProfileService } from './profiles';

export * from './context';
export * as citasSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `citas`. */
export const CITAS_MIGRATIONS = `${__dirname}/../drizzle`;

export function createCitas(ctx: CitasContext) {
  const media = new CitasMediaService(ctx);
  const preferences = new PreferencesService(ctx);
  const profiles = new ProfileService(ctx, media, preferences);
  return {
    media,
    preferences,
    profiles,
    /** Foto o nota de voz, para quien puede ver el perfil de su dueño. */
    openMedia: (viewerId: string, mediaId: string, range?: ByteRange) =>
      media.open(mediaId, profiles.canSeeMediaOf(viewerId), range),
    /** Preferencias de búsqueda, solo con un perfil de Citas propio (CIT-34). */
    async setPreferences(accountId: string, change: DatingPreferences) {
      await profiles.assertExists(accountId);
      return preferences.set(accountId, change);
    },
    /** Borra las subidas de hace más de un día que nadie usa. Se llama cada hora desde el servidor. */
    purgeOrphans: () => media.purgeOrphans((ownerId) => profiles.inUse(ownerId)),
    /** Borra todo lo de una cuenta al borrarla (NUC-24). */
    purgeAccount: (accountId: string) => profiles.remove(accountId),
  };
}
export type Citas = ReturnType<typeof createCitas>;
