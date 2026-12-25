import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { useResource } from '@/api/useResource';
import { useSectionPage } from '@/shell/SectionContext';
import { useVisibleRefresh } from './visible';

/**
 * Como useResource, pero vuelve a cargar al volver a la pantalla (tras editar o seguir), también
 * cuando es una sección de su pilar y se vuelve a ella por las pestañas: la ruta no cambia.
 */
export function useFocusedResource<T>(load: () => Promise<T>) {
  const resource = useResource(load);
  useVisibleRefresh(resource.reload);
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
  const active = useSectionPage()?.active ?? true;
  const left = useRef(false);
  const seen = useRef(active);
  useEffect(() => {
    if (active && left.current) void reload.current();
    left.current = !active && seen.current;
    seen.current ||= active;
  }, [active]);
  return resource;
}
