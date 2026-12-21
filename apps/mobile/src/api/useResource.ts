import { useCallback, useEffect, useState } from 'react';
import { ApiError } from './client';

/** Carga datos del servidor al montar la pantalla y permite recargarlos tras un cambio. */
export function useResource<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  /** Lo pedido no existe o se ha borrado: no es un fallo de conexión. */
  const [missing, setMissing] = useState(false);
  const reload = useCallback(async () => {
    try {
      setData(await load());
      setFailed(false);
      setMissing(false);
    } catch (error) {
      setFailed(true);
      setMissing(error instanceof ApiError && error.code === 'NOT_FOUND');
    }
  }, [load]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, failed, missing, reload };
}
