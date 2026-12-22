import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useResource } from '@/api/useResource';

/** Como useResource, pero vuelve a cargar al volver a la pantalla (tras editar o seguir). */
export function useFocusedResource<T>(load: () => Promise<T>) {
  const resource = useResource(load);
  const { reload } = resource;
  // Al abrirse ya carga useResource: el primer foco no repite la petición.
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) void reload();
      opened.current = true;
    }, [reload]),
  );
  return resource;
}
