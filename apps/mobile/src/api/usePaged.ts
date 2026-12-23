import { useCallback, useEffect, useRef, useState } from 'react';
import { useAction } from './useAction';
import { useRetryWhile } from './useRetryWhile';

export interface Page<T> {
  items: T[];
  next: string | null;
}

/**
 * Lista paginada por cursor: carga la primera página al montar y añade las siguientes con `more`.
 * `fetchPage` debe ser estable (useCallback) para no recargar en cada render.
 */
export function usePaged<T>(fetchPage: (cursor: string | null) => Promise<Page<T>>) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const load = useAction(
    useCallback(
      async (cursor: string | null) => {
        const page = await fetchPage(cursor);
        setItems((current) => (cursor ? [...current, ...page.items] : page.items));
        setNext(page.next);
        setLoaded(true);
      },
      [fetchPage],
    ),
  );
  const { run } = load;
  const reload = useCallback(() => void run(null), [run]);
  useEffect(reload, [reload]);
  // Durante un reintento el error se borra un momento: sigue contando como sin conexión hasta que
  // el intento acaba, para que la espera crezca en vez de empezar de cero.
  const offline = useRef(false);
  if (load.errorCode === 'NETWORK') offline.current = true;
  else if (!load.busy) offline.current = false;
  useRetryWhile(offline.current && !loaded, reload);
  const more = useCallback(() => {
    if (next && !load.busy) void run(next);
  }, [next, load.busy, run]);
  return {
    items,
    setItems,
    next,
    loaded,
    failed: !!load.error && !loaded,
    busy: load.busy,
    reload,
    more,
  };
}
