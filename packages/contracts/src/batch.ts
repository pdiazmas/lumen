/**
 * Hace un trabajo con cada elemento, de uno en uno. El que falla no deja sin intentar a los demás,
 * pero al acabar se dice: un fallo callado no lo ve nadie, y aquí se mueve dinero y se borran datos.
 * Si uno falla por tiempo, quien tenía que contestar está caído: no se espera lo mismo por cada uno.
 */
export async function eachOrFail<T>(
  items: readonly T[],
  work: (item: T) => Promise<unknown>,
): Promise<number> {
  const errors: unknown[] = [];
  for (const item of items) {
    await work(item).catch((error: unknown) => errors.push(error));
    const last = errors.at(-1);
    if (last instanceof Error && last.name === 'TimeoutError') break;
  }
  if (errors.length) {
    throw new Error(`Han fallado ${errors.length} de ${items.length}`, { cause: errors[0] });
  }
  return items.length;
}
