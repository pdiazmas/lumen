import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './client';

/** Carga datos del servidor al montar la pantalla y permite recargarlos tras un cambio. */
export function useResource<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  /** Lo pedido no existe o se ha borrado: no es un fallo de conexión. */
  const [missing, setMissing] = useState(false);
  // Si se pide dos veces seguidas (escribir en un buscador), solo vale la última respuesta.
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const loaded = await load();
      if (request !== latest.current) return;
      setData(loaded);
      setFailed(false);
      setMissing(false);
    } catch (error) {
      if (request !== latest.current) return;
      setFailed(true);
      setMissing(error instanceof ApiError && error.code === 'NOT_FOUND');
    }
  }, [load]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, failed, missing, reload };
}
