'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from './api';

export interface Resource<T> {
  /** Lo último que se cargó con las `deps` actuales; nunca lo de otra búsqueda u otro caso. */
  data: T | null;
  error: unknown;
  reload: () => void;
}

interface Loaded<T> {
  from: () => Promise<T>;
  data: T | null;
  error: unknown;
}

/** Carga datos del panel y permite recargarlos tras una acción. */
export function useResource<T>(load: () => Promise<T>, deps: readonly unknown[]): Resource<T> {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const from = useCallback(load, deps);
  const [loaded, setLoaded] = useState<Loaded<T>>({ from, data: null, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    from().then(
      (data) => active && setLoaded({ from, data, error: null }),
      (error: unknown) =>
        active &&
        // Al fallar una recarga se conserva lo que había, con el error a la vista.
        setLoaded((last) => ({ from, data: last.from === from ? last.data : null, error })),
    );
    return () => {
      active = false;
    };
  }, [from, version]);
  const current = loaded.from === from ? loaded : { data: null, error: null };
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: current.data, error: current.error, reload };
}

export const isForbidden = (error: unknown) =>
  error instanceof ApiError && error.code === 'FORBIDDEN';
