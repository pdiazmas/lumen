import { useCallback } from 'react';
import { useFocusedResource } from './useFocusedResource';

/**
 * Como useFocusedResource, para lo que cambia con lo elegido en la pantalla (un filtro, un día): la
 * respuesta solo vale para lo que se pidió. Mientras llega la nueva, o si falla, no hay datos, en vez
 * de enseñar los de antes como si fueran los de ahora.
 */
export function useResourceFor<T>(load: () => Promise<T>) {
  const { data, ...rest } = useFocusedResource(
    useCallback(async () => ({ load, value: await load() }), [load]),
  );
  return { ...rest, data: data?.load === load ? data.value : null };
}
