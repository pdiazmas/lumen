import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, isPassing } from '@/api/client';
import { useRetryWhile } from '@/api/useRetryWhile';
import { useVisibleRefresh } from '@/api/visible';
import { DEBOUNCE_MS } from './useDebounced';

const MIN_LENGTH = 2;
const isPaused = (error: unknown) => error instanceof ApiError && error.code === 'PILLAR_DISABLED';

/** Cuántos resultados hay: `null` mientras se busca y `'failed'` si no se ha podido buscar. */
export type SearchCount = number | null | 'failed';

/**
 * Resultados de una búsqueda con una pausa entre teclas, para no lanzar una petición por letra.
 * `null` mientras no hay nada que enseñar. Un fallo no es «sin resultados»: se dice por `onFound`,
 * y `refreshVisible` lo vuelve a intentar. Con el pilar en pausa no hay nada que reintentar: no aporta
 * ningún resultado y los demás siguen.
 */
export function useSearchResults<T>(
  query: string,
  search: (q: string) => Promise<T[]>,
  /** Para que quien junta varias búsquedas sepa si todas salen vacías o si alguna ha fallado. */
  onFound?: (count: SearchCount) => void,
) {
  const [found, setFound] = useState<{ q: string; results: T[] | null; error?: unknown }>({
    q: '',
    results: null,
  });
  const q = query.trim();
  // Solo vale la última búsqueda pedida: la de un texto anterior que llega tarde se descarta.
  const latest = useRef(0);
  const run = useCallback(async () => {
    const request = ++latest.current;
    const show = (results: T[] | null, error?: unknown) =>
      request === latest.current && setFound({ q, results, error });
    if (q.length < MIN_LENGTH) return void show(null);
    await search(q).then(
      (results) => show(results),
      // Con ese mismo texto ya había algo: ponerlo al día ha fallado, pero sigue valiendo.
      (error: unknown) =>
        isPaused(error)
          ? show([])
          : request === latest.current &&
            setFound((before) =>
              before.q === q && before.results ? before : { q, results: null, error },
            ),
    );
  }, [q, search]);
  useEffect(() => {
    if (q.length < MIN_LENGTH) {
      void run();
      return undefined;
    }
    const timer = setTimeout(() => void run(), DEBOUNCE_MS);
    return () => {
      latest.current += 1;
      clearTimeout(timer);
    };
  }, [q, run]);
  useVisibleRefresh(run);
  // Lo encontrado antes sigue a la vista hasta que llega lo nuevo, pero no cuenta como suyo.
  const failed = found.q === q && found.error !== undefined;
  useRetryWhile(failed && isPassing(found.error), run);
  const count = found.q !== q ? null : failed ? 'failed' : (found.results?.length ?? null);
  useEffect(() => onFound?.(count), [count, onFound]);
  return found.results;
}

/** Lo que recibe el bloque de resultados de un pilar en la búsqueda global. */
export interface SearchBlockProps {
  query: string;
  onFound?: (count: SearchCount) => void;
}
