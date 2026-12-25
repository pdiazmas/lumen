/** Archivos que se borran a la vez: una baja con cientos no puede ir de uno en uno (GRA-05). */
export const FILES_AT_ONCE = 8;

/**
 * Hace un trabajo con cada elemento, de uno en uno o de `atOnce` en `atOnce`. El que falla no deja sin intentar a los demás,
 * pero al acabar se dice: un fallo callado no lo ve nadie, y aquí se mueve dinero y se borran datos.
 * Si uno falla por tiempo, quien tenía que contestar está caído: no se espera lo mismo por cada uno.
 */
export async function eachOrFail<T>(
  items: readonly T[],
  work: (item: T) => Promise<unknown>,
  atOnce = 1,
): Promise<number> {
  const errors: unknown[] = [];
  for (let i = 0; i < items.length; i += atOnce) {
    const batch = items.slice(i, i + atOnce);
    await Promise.all(batch.map((item) => work(item).catch((error) => errors.push(error))));
    if (errors.some((error) => error instanceof Error && error.name === 'TimeoutError')) break;
  }
  if (errors.length) {
    throw new Error(`Han fallado ${errors.length} de ${items.length}`, { cause: errors[0] });
  }
  return items.length;
}
