import { useEffect, useState } from 'react';

const DEBOUNCE_MS = 300;
const MIN_LENGTH = 2;

/**
 * Resultados de una búsqueda con una pausa entre teclas, para no lanzar una petición por letra.
 * `null` mientras no hay nada que buscar; si falla, lista vacía (la búsqueda global sigue con lo demás).
 */
export function useSearchResults<T>(
  query: string,
  search: (q: string) => Promise<T[]>,
  /** Cuántos hay (`null` mientras se busca), para que quien junta varias búsquedas sepa si todas salen vacías. */
  onFound?: (count: number | null) => void,
) {
  const [results, setResults] = useState<T[] | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (q.length < MIN_LENGTH) {
      setResults(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      search(q)
        .then((found) => current && setResults(found))
        .catch(() => current && setResults([]));
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, search]);
  const count = results?.length ?? null;
  useEffect(() => onFound?.(count), [count, onFound]);
  return results;
}

/** Lo que recibe el bloque de resultados de un pilar en la búsqueda global. */
export interface SearchBlockProps {
  query: string;
  onFound?: (count: number | null) => void;
}
