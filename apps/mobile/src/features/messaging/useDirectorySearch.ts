import { DirectorySearchQuerySchema } from '@lumen/contracts';
import { directoryApi } from '@/messaging/api';
import { useSearchResults, type SearchCount } from '@/shell/useSearchResults';

/** Busca personas por nombre o @usuario; un texto que el directorio no admite no llega a pedirse. */
export function useDirectorySearch(query: string, onFound?: (count: SearchCount) => void) {
  const parsed = DirectorySearchQuerySchema.safeParse({ q: query });
  return useSearchResults(parsed.success ? parsed.data.q : '', directoryApi.search, onFound);
}
