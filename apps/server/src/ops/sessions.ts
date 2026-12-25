/**
 * Cierra las sesiones abiertas de todas las personas y del panel: tras una clave o una base filtradas
 * no se sabe cuáles son de un intruso, y cambiar la clave no lo echa (SIM-03).
 *
 *   node dist/ops/sessions.js cerrar-todas [--desde 2026-12-25T10:00Z]
 *
 * Solo lee DATABASE_SERVER_URL y STAFF_MASTER_KEY, así que se puede ejecutar desde otro ordenador.
 */
import { identitySchema } from '@lumen/identity';
import { and, gte, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { loadStaffConfig, moduleDatabaseUrl } from '../config';
import { createPool } from '../database';
import { openStaff } from '../moderation/bootstrap';

/** `since`: solo las abiertas desde entonces. Devuelve cuántas ha cerrado de cada clase. */
export async function closeAllSessions(env = process.env, since?: Date) {
  const { sessions } = identitySchema;
  // Lo del panel primero: queda en el registro aunque lo demás falle.
  const { staff, close } = await openStaff(loadStaffConfig(env));
  const team = await staff.sessions.closeAll(since).finally(close);
  const pool = createPool(moduleDatabaseUrl('identity', env));
  try {
    const closed = await drizzle({ client: pool })
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(isNull(sessions.revokedAt), since && gte(sessions.createdAt, since)));
    return { people: closed.rowCount ?? 0, team };
  } finally {
    await pool.end();
  }
}

async function main([command, option, value]: string[]) {
  const since = option === '--desde' && value ? new Date(value) : undefined;
  if (command !== 'cerrar-todas' || (option && !since?.getTime()))
    throw new Error('Uso: sessions.js cerrar-todas [--desde 2026-12-25T10:00Z]');
  const { people, team } = await closeAllSessions(process.env, since);
  process.stdout.write(`Sesiones cerradas: ${people} de personas y ${team} del panel\n`);
}

if (require.main === module)
  main(process.argv.slice(2)).catch((error: Error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
