import { LumenError } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { AccountRow } from './accounts';
import type { IdentityContext } from './context';
import { accounts } from './schema';

/** Una transacción abierta sobre la base de identidad. */
export type IdentityTx = Parameters<Parameters<IdentityContext['db']['transaction']>[0]>[0];

const UNIQUE_VIOLATION = '23505';

/** Si el error de la base es de una clave repetida. Drizzle envuelve el original en `cause`. */
export function isUniqueViolation(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause)
    if ((e as { code?: string }).code === UNIQUE_VIOLATION) return true;
  return false;
}

/**
 * La cuenta, con su fila bloqueada hasta el final de la transacción: lo que cambia factores o
 * estado de una misma cuenta pasa de uno en uno.
 */
export async function lockAccount(tx: IdentityTx, accountId: string): Promise<AccountRow> {
  const [row] = await tx.select().from(accounts).where(eq(accounts.id, accountId)).for('update');
  if (!row) throw new LumenError('NOT_FOUND');
  return row;
}
