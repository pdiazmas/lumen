/** No hay sitio o memoria para trabajar ahora: repetir dentro de un rato tiene sentido. */
export class MediaUnavailableError extends Error {
  readonly code = 'MEDIA_UNAVAILABLE';
  override readonly name = 'MediaUnavailableError';
}

/**
 * Cola de un solo trabajo a la vez. Recodificar gasta cientos de megas: dos trabajos juntos agotan
 * la memoria de un servidor pequeño. Con la cola llena se rechaza al momento, en vez de acumular.
 */
export function createQueue(maxWaiting: number) {
  let last: Promise<unknown> = Promise.resolve();
  let pending = 0;
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (pending > maxWaiting) throw new MediaUnavailableError();
    pending += 1;
    const run = last.then(task);
    last = run.catch(() => undefined);
    try {
      return await run;
    } finally {
      pending -= 1;
    }
  };
}

/** Los vídeos tardan: tienen su cola para no hacer esperar a las fotos y las notas de voz. */
export const videoQueue = createQueue(4);
export const lightQueue = createQueue(24);
