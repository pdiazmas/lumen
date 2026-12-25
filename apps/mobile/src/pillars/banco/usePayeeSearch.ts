import { useCallback, useState } from 'react';
import { useResource } from '@/api/useResource';
import { useDebounced } from '@/shell/useDebounced';
import { bancoApi } from './api';

/** El servidor busca por @usuario a partir de dos letras (NUC-19). */
const QUERY_MIN = 2;

/**
 * Gente reciente y búsqueda por @usuario entre quienes tienen cuenta en Banco. Los resultados son
 * siempre los de lo escrito ahora: con la respuesta en camino o perdida no se dice que no hay nadie.
 */
export function usePayeeSearch() {
  const [query, setQuery] = useState('');
  const term = query.trim().replace(/^@/, '').toLowerCase();
  const typed = term.length >= QUERY_MIN ? term : '';
  const search = useDebounced(typed);
  const { data, failed, missing, reload } = useResource(
    useCallback(async () => ({ search, ...(await bancoApi.payees(search)) }), [search]),
  );
  const answered = data?.search === typed;
  const results = answered ? data.results : [];
  return {
    query,
    setQuery,
    results,
    recent: data?.recent ?? [],
    failed: failed && !answered,
    missing,
    /** Se ha buscado a alguien y no está. */
    nobody: answered && !!typed && !results.length,
    /** Sin buscar nada y sin gente reciente. */
    empty: answered && !typed && !data.recent.length,
    reload,
  };
}
