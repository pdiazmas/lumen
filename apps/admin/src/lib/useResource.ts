'use client';
import { useCallback, useEffect, useState } from 'react';

interface Resource<T> {
  data: T | null;
  error: string | null;
  reload: () => void;
}

/** Carga datos del panel y permite recargarlos tras una acción. */
export function useResource<T>(load: () => Promise<T>, deps: readonly unknown[]): Resource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  useEffect(() => {
    let active = true;
    setError(null);
    run().then(
      (value) => active && setData(value),
      (e: unknown) => active && setError(e instanceof Error ? e.message : 'ERROR'),
    );
    return () => {
      active = false;
    };
  }, [run, version]);
  return { data, error, reload: () => setVersion((v) => v + 1) };
}
