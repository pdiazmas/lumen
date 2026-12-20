import { DirectorySearchQuerySchema, type PublicProfile } from '@lumen/contracts';
import { useEffect, useState } from 'react';
import { directoryApi } from '@/messaging/api';

const DEBOUNCE_MS = 300;

/** Busca por @usuario con una pausa entre teclas, para no lanzar una petición por letra. */
export function useDirectorySearch(query: string): PublicProfile[] | null {
  const [results, setResults] = useState<PublicProfile[] | null>(null);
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
        .catch(() => current && setResults([]));
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);
  return results;
}
