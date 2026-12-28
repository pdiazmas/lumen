import type { SocialPerson } from '@lumen/contracts';
import { useCallback } from 'react';
import { usePaged } from '@/api/usePaged';
import { useDebounced } from '@/shell/useDebounced';
import { socialApi, type PeopleList } from './api';

/** Seguidores, seguidos o solicitudes, por páginas; el servidor busca entre todos, no solo aquí. */
export function usePeople(accountId: string, list: PeopleList, search: string) {
  const query = useDebounced(search.trim().replace(/^@/, ''));
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await socialApi.people(accountId, list, cursor, query);
      return { items: page.people, next: page.next };
    },
    [accountId, list, query],
  );
  return usePaged<SocialPerson>(fetchPage);
}
