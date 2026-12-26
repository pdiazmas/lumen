import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useFocusedResource } from '@/api/useFocusedResource';

/** Sube cada vez que llegan avisos nuevos con la app abierta. */
const useFreshNotices = create<{ arrivals: number }>(() => ({ arrivals: 0 }));

export const noticesArrived = () =>
  useFreshNotices.setState(({ arrivals }) => ({ arrivals: arrivals + 1 }));

/**
 * Como useFocusedResource, para lo que cambia cuando llega un aviso (la campana, el saldo de Inicio,
 * el propio centro): se pone al día en ese momento, sin esperar a que se vuelva a entrar.
 */
export function useFreshResource<T>(load: () => Promise<T>) {
  const resource = useFocusedResource(load);
  const { reload } = resource;
  const arrivals = useFreshNotices((s) => s.arrivals);
  // Los que llegaron antes de abrir la pantalla ya vienen en su primera carga.
  const known = useRef(arrivals);
  useEffect(() => {
    if (known.current === arrivals) return;
    known.current = arrivals;
    void reload();
  }, [arrivals, reload]);
  return resource;
}
