import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './client';
import { useRetryWhile } from './useRetryWhile';

/** Respuestas que reintentar no arregla: lo pedido no está para esta cuenta. */
const GONE: string[] = ['NOT_FOUND', 'FORBIDDEN'];

/** Carga datos del servidor al montar la pantalla y permite recargarlos tras un cambio. */
export function useResource<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  /** Lo pedido no existe, se ha borrado o no es de quien pregunta: no es un fallo de conexión. */
  const [missing, setMissing] = useState(false);
  const [offline, setOffline] = useState(false);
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
      setOffline(false);
    } catch (error) {
      if (request !== latest.current) return;
      setFailed(true);
      setMissing(error instanceof ApiError && GONE.includes(error.code));
      setOffline(error instanceof ApiError && error.code === 'NETWORK');
    }
  }, [load]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useRetryWhile(offline, reload);
  /** Pone lo que ha contestado una acción sin volver a pedirlo; lo que esté en camino ya no vale. */
  const replace = useCallback((next: T) => {
    latest.current += 1;
    setData(next);
    setFailed(false);
  }, []);
  return { data, failed, missing, reload, replace };
}
