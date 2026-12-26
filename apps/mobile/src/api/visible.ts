import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useSectionPage } from '@/shell/SectionContext';

type Reload = () => Promise<unknown>;

const visible = new Set<Reload>();

/** Vuelve a pedir lo que se está viendo ahora mismo, y acaba cuando ha llegado todo. */
export const refreshVisible: Reload = () => Promise.all([...visible].map((reload) => reload()));

/**
 * Mientras la pantalla está a la vista, `reload` responde a `refreshVisible`: tirar para recargar
 * en Inicio, o volver a la app después de un rato, actualiza todas sus tarjetas y no solo una. Las
 * otras secciones de un pilar, abiertas pero sin verse, esperan a que se vuelva a ellas.
 */
export function useVisibleRefresh(reload: Reload) {
  const latest = useRef(reload);
  latest.current = reload;
  const active = useSectionPage()?.active ?? true;
  useFocusEffect(
    useCallback(() => {
      if (!active) return undefined;
      const run = () => latest.current();
      visible.add(run);
      return () => void visible.delete(run);
    }, [active]),
  );
}
