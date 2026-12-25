import type { ByteRange, DatingPreferences, LocationUpdate } from '@lumen/contracts';
import type { CitasContext } from './context';
import { citasCenterSource } from './center';
import { DiscoveryService } from './discovery';
import { exportCitasAccount } from './export';
import { HiddenService } from './hidden';
import { LikeService } from './likes';
import { MatchService } from './matches';
import { PlanService } from './plans';
import { SafetyService } from './safety';
import { CitasModeration } from './moderation';
import { CitasMediaService } from './media';
import { PreferencesService } from './preferences';
import { ProfileService } from './profiles';

export * from './context';
export { CITAS_COPY } from './export';
export { deriveCitasKeys, type CitasKeys } from './sealing';
export * as citasSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `citas`. */
export const CITAS_MIGRATIONS = `${__dirname}/../drizzle`;

export function createCitas(ctx: CitasContext) {
  const media = new CitasMediaService(ctx);
  const preferences = new PreferencesService(ctx);
  const plans = new PlanService(ctx);
  const hidden = new HiddenService(ctx);
  const profiles = new ProfileService(ctx, media, preferences, plans, hidden);
  const likes = new LikeService(ctx, profiles, plans, hidden);
  const matches = new MatchService(ctx, profiles, likes, plans);
  const safety = new SafetyService(ctx, profiles, likes);
  const discovery = new DiscoveryService(ctx, profiles, preferences, likes, matches, plans, hidden);
  return {
    media,
    preferences,
    profiles,
    likes,
    discovery,
    matches,
    safety,
    plans,
    hidden,
    /** Retirar perfiles y enseñar las pruebas de las denuncias al equipo (TRV-07). */
    moderation: new CitasModeration(ctx, profiles, safety),
    /** Matches y likes para el centro de avisos y el Inicio del Núcleo (TRV-02, TRV-04). */
    center: citasCenterSource(ctx, profiles, matches),
    /** Ubicación aproximada para las distancias, solo con perfil propio. */
    locate: (accountId: string, location: LocationUpdate) => profiles.locate(accountId, location),
    /** Foto o nota de voz, para quien puede ver el perfil de su dueño. */
    openMedia: (viewerId: string, mediaId: string, range?: ByteRange) =>
      media.open(mediaId, profiles.canSeeMediaOf(viewerId), range),
    /** Preferencias de búsqueda, solo con un perfil de Citas propio (CIT-34). */
    async setPreferences(accountId: string, change: DatingPreferences) {
      await profiles.assertExists(accountId);
      return preferences.set(accountId, change);
    },
    /** Borra las subidas de hace más de un día que nadie usa. Se llama cada hora desde el servidor. */
    purgeOrphans: () => media.purgeOrphans(),
    /** Al bloquear se borran los likes entre las dos personas (NUC-19). */
    onBlocked: (a: string, b: string) => likes.removeBetween(a, b),
    /** Copia de los datos de la cuenta (NUC-17). */
    exportAccount: (accountId: string) => exportCitasAccount(ctx, profiles, safety, accountId),
    /** Borra todo lo de una cuenta al borrarla (NUC-24). */
    async purgeAccount(accountId: string): Promise<void> {
      await likes.purge(accountId);
      await safety.purge(accountId);
      await hidden.purge(accountId);
      await plans.purge(accountId);
      await profiles.purge(accountId);
    },
  };
}
export type Citas = ReturnType<typeof createCitas>;
