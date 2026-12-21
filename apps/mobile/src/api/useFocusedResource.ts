import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useResource } from '@/api/useResource';

/** Como useResource, pero vuelve a cargar al volver a la pantalla (tras editar o seguir). */
export function useFocusedResource<T>(load: () => Promise<T>) {
  const resource = useResource(load);
  const { reload } = resource;
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return resource;
}
