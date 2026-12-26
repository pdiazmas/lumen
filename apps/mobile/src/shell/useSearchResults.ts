import { useCallback, useEffect, useRef, useState } from 'react';
import { useVisibleRefresh } from '@/api/visible';
import { DEBOUNCE_MS } from './useDebounced';

const MIN_LENGTH = 2;

/** Cuántos resultados hay: `null` mientras se busca y `'failed'` si no se ha podido buscar. */
export type SearchCount = number | null | 'failed';

/**
 * Resultados de una búsqueda con una pausa entre teclas, para no lanzar una petición por letra.
 * `null` mientras no hay nada que enseñar. Un fallo no es «sin resultados»: se dice por `onFound`,
 * y `refreshVisible` lo vuelve a intentar.
 */
export function useSearchResults<T>(
  query: string,
  search: (q: string) => Promise<T[]>,
  /** Para que quien junta varias búsquedas sepa si todas salen vacías o si alguna ha fallado. */
  onFound?: (count: SearchCount) => void,
) {
  const [found, setFound] = useState<{ q: string; results: T[] | null; failed: boolean }>({
    q: '',
    results: null,
    failed: false,
  });
  const q = query.trim();
  // Solo vale la última búsqueda pedida: la de un texto anterior que llega tarde se descarta.
  const latest = useRef(0);
  const run = useCallback(async () => {
    const request = ++latest.current;
    const show = (results: T[] | null, failed = false) =>
      request === latest.current && setFound({ q, results, failed });
    if (q.length < MIN_LENGTH) return void show(null);
    await search(q).then(show, () => show(null, true));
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
  const count = found.q !== q ? null : found.failed ? 'failed' : (found.results?.length ?? null);
  useEffect(() => onFound?.(count), [count, onFound]);
  return found.results;
}

/** Lo que recibe el bloque de resultados de un pilar en la búsqueda global. */
export interface SearchBlockProps {
  query: string;
  onFound?: (count: SearchCount) => void;
}
