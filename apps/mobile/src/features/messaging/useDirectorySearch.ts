import { DirectorySearchQuerySchema, type PublicProfile } from '@lumen/contracts';
import { useEffect, useState } from 'react';
import { directoryApi } from '@/messaging/api';

const DEBOUNCE_MS = 300;

/**
 * Busca por nombre o @usuario con una pausa entre teclas, para no lanzar una petición por letra.
 * null: aún no se ha buscado; 'failed': no se ha podido, que no es lo mismo que no encontrar a nadie.
 */
export function useDirectorySearch(query: string): PublicProfile[] | 'failed' | null {
  const [results, setResults] = useState<PublicProfile[] | 'failed' | null>(null);
  useEffect(() => {
    const parsed = DirectorySearchQuerySchema.safeParse({ q: query });
    if (!parsed.success) {
      setResults(null);
      return;
    }
    const { q } = parsed.data;
    let current = true;
    const timer = setTimeout(() => {
      directoryApi
        .search(q)
        .then((found) => current && setResults(found))
        .catch(() => current && setResults('failed'));
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);
  return results;
}
