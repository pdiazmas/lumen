import type { Readable } from 'node:stream';
import { LumenError } from './errors';
import type { BlobStore } from './storage';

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

/**
 * Sube los archivos de una fila ya escrita: así, si algo se corta en medio, la limpieza sabe qué borrar
 * (DOR-02). `kept` devuelve la fila si sigue ahí: si se la ha llevado una baja mientras subían, nadie
 * más sabría que existen y se borran (RED10-03).
 */
export async function putFiles(
  blobs: BlobStore,
  files: readonly { key: string; body: Readable; maxBytes: number }[],
  kept: (sizes: number[]) => Promise<unknown[]>,
): Promise<void> {
  const sizes: number[] = [];
  for (const { key, body, maxBytes } of files) sizes.push(await blobs.put(key, body, maxBytes));
  if ((await kept(sizes)).length) return;
  await eachOrFail(files, ({ key }) => blobs.delete(key));
  throw new LumenError('CONFLICT');
}
