import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useResource } from '@/api/useResource';

/** Como useResource, pero vuelve a cargar al volver a la pantalla (tras editar o seguir). */
export function useFocusedResource<T>(load: () => Promise<T>) {
  const resource = useResource(load);
  // Si cambia lo que se carga (un filtro), useResource ya vuelve a pedir: aquí solo cuenta el foco.
  const reload = useRef(resource.reload);
  reload.current = resource.reload;
  // Al abrirse ya carga useResource: el primer foco no repite la petición.
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) void reload.current();
      opened.current = true;
    }, []),
  );
  return resource;
}
