import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  TRABAJO_MIGRATIONS,
  createTrabajo,
  trabajoSchema,
  type IdentityPort,
  type Trabajo,
  type TrabajoDb,
} from '@lumen/trabajo';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

/** La identidad vista desde Trabajo: solo si la persona es adulta verificada (NUC-06). */
export const trabajoIdentityPort = (identity: Identity): IdentityPort => ({
  isVerified: async (accountId) => {
    const [profile] = await identity.directory.profiles([accountId]);
    return profile?.verified ?? false;
  },
});

/**
 * Trabajo, si su base de datos está configurada. Fuera de producción arranca con las empresas y
 * ofertas de prueba.
 */
export async function bootstrapTrabajo(
  config: AppConfig,
  identity?: Identity,
): Promise<{ trabajo?: Trabajo }> {
  if (!config.trabajo || !identity) return {};
  await initCrypto();
  const { db } = await openDatabase(config.trabajo.databaseUrl, trabajoSchema, TRABAJO_MIGRATIONS);
  const trabajo = createTrabajo({
    db: db as unknown as TrabajoDb,
    identity: trabajoIdentityPort(identity),
    clock: { now: () => new Date() },
  });
  if (config.env !== 'production') await trabajo.seedDemo();
  return { trabajo };
}
