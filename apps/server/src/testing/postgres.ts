import { Client } from 'pg';

const SERVER = process.env.TEST_POSTGRES_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432';

/** Dirección de una base de pruebas `lumen_*` que aún no existe. */
export async function freshDatabase(name: string): Promise<string> {
  await onServer(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  return `${SERVER}/${name}`;
}

/** Ejecuta una orden de administración fuera de la base que se prueba. */
export async function onServer(statement: string, values: unknown[] = []) {
  const client = new Client({ connectionString: `${SERVER}/postgres` });
  await client.connect();
  try {
    return (await client.query(statement, values)).rows;
  } finally {
    await client.end();
  }
}
