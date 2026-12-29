/** Utilidades de prueba: la Tienda sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import { initCrypto } from '@lumen/crypto';
import { MemoryBlobStore } from '@lumen/messaging';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTienda, TIENDA_MIGRATIONS, type TiendaDb, type TiendaPorts } from './index';
import * as schema from './schema';

/** La cartera y la identidad las pone quien prueba (las reales en las pruebas del servidor). */
export async function createTestTienda(
  ports: TiendaPorts | ((db: TiendaDb, clock: { now(): Date }) => TiendaPorts),
) {
  await initCrypto();
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: TIENDA_MIGRATIONS });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const blobs = new MemoryBlobStore();
  const shared = { db: db as unknown as TiendaDb, blobs, clock };
  const tienda = createTienda({
    ...shared,
    ...(typeof ports === 'function' ? ports(shared.db, clock) : ports),
  });
  return { tienda, clock, client, close: () => client.close() };
}
