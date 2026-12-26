import { DirectorySearchQuerySchema } from '@lumen/contracts';
import { directoryApi } from '@/messaging/api';
import { useSearchResults, type SearchCount } from '@/shell/useSearchResults';

const nobody = () => Promise.resolve([]);

/** Nada o una sola letra, con @ o sin él: todavía se está escribiendo. */
export const tooShort = (query: string) => /^\s*@?.?\s*$/u.test(query);

/**
 * Busca personas por nombre o @usuario. Un texto que no puede ser ni una cosa ni la otra no llega a
 * pedirse, pero cuenta como «nadie»: si no, quien espera el resultado se quedaría esperando.
 */
export function useDirectorySearch(query: string, onFound?: (count: SearchCount) => void) {
  const parsed = DirectorySearchQuerySchema.safeParse({ q: query });
  return useSearchResults(
    tooShort(query) ? '' : parsed.success ? parsed.data.q : query,
    parsed.success ? directoryApi.search : nobody,
    onFound,
  );
}
