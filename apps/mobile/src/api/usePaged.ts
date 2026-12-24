import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './client';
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
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  /** Se está pidiendo otra vez desde el principio, no la página siguiente. */
  const [refreshing, setRefreshing] = useState(false);
  // Cada petición lleva su número: si se pide otra (cambia el filtro a mitad de carga), la respuesta
  // de la anterior se descarta en vez de bloquear la nueva.
  const latest = useRef(0);
  const run = useCallback(
    async (cursor: string | null) => {
      const request = ++latest.current;
      setBusy(true);
      setRefreshing(cursor === null);
      setErrorCode(null);
      try {
        const page = await fetchPage(cursor);
        if (request !== latest.current) return;
        setItems((current) => (cursor ? [...current, ...page.items] : page.items));
        setNext(page.next);
        setLoaded(true);
      } catch (error) {
        if (request !== latest.current) return;
        setErrorCode(error instanceof ApiError ? error.code : 'INTERNAL');
      } finally {
        if (request === latest.current) {
          setBusy(false);
          setRefreshing(false);
        }
      }
    },
    [fetchPage],
  );
  const reload = useCallback(() => void run(null), [run]);
  useEffect(reload, [reload]);
  // Durante un reintento el error se borra un momento: sigue contando como sin conexión hasta que
  // el intento acaba, para que la espera crezca en vez de empezar de cero.
  const offline = useRef(false);
  if (errorCode === 'NETWORK') offline.current = true;
  else if (!busy) offline.current = false;
  useRetryWhile(offline.current && !loaded, reload);
  const more = useCallback(() => {
    if (next && !busy) void run(next);
  }, [next, busy, run]);
  return {
    items,
    setItems,
    next,
    loaded,
    failed: errorCode !== null && !loaded,
    /** Falló la página siguiente (o recargar): lo que ya había sigue a la vista. */
    moreFailed: errorCode !== null && loaded,
    refreshing: refreshing && loaded,
    busy,
    reload,
    more,
  };
}
