/** Lo mínimo de la base de datos que hace falta para llevar la versión del esquema. */
export interface VersionedDb {
  getFirstAsync<T>(sql: string): Promise<T | null>;
  execAsync(sql: string): Promise<void>;
}

/** La app instalada es más antigua que la base: no se toca, para no estropear datos que no entiende. */
export class NewerSchemaError extends Error {
  constructor(found: number, known: number) {
    super(`La base local es de la versión ${found} y esta app solo conoce hasta la ${known}`);
  }
}

/**
 * Lleva la base hasta la última versión del esquema (EST-79). Cada paso se aplica una sola vez, en
 * orden y dentro de una transacción junto con su número de versión: o queda entero o no queda.
 * Los pasos ya publicados no se cambian; un cambio de esquema es un paso nuevo al final.
 */
export async function migrate(db: VersionedDb, steps: readonly string[]): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current > steps.length) throw new NewerSchemaError(current, steps.length);
  for (let version = current; version < steps.length; version++) {
    await db.execAsync('BEGIN');
    try {
      await db.execAsync(steps[version]!);
      // El número lo pone este código, no llega de fuera, y PRAGMA no admite parámetros.
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
      await db.execAsync('COMMIT');
    } catch (error) {
      await db.execAsync('ROLLBACK');
      throw error;
    }
  }
}
