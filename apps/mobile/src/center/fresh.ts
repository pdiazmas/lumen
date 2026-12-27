import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useFocusedResource } from '@/api/useFocusedResource';
import { onSignOut } from '@/state/session';

/** Los avisos con la app abierta: `arrivals` sube cada vez que llegan y `unread` son los que hay sin ver. */
export const useFreshNotices = create<{ arrivals: number; unread: number }>(() => ({
  arrivals: 0,
  unread: 0,
}));

/** `partial`: un pilar no ha contestado y sus avisos no están en la cuenta. Entonces no se baja. */
export const noticesUnread = (unread: number, partial = false) =>
  useFreshNotices.setState((now) => ({ unread: partial ? Math.max(unread, now.unread) : unread }));
onSignOut(() => noticesUnread(0));

export const noticesArrived = () =>
  useFreshNotices.setState(({ arrivals }) => ({ arrivals: arrivals + 1 }));

/**
 * Como useFocusedResource, para lo que cambia cuando llega un aviso (la campana, el saldo de Inicio,
 * el propio centro): se pone al día en ese momento, sin esperar a que se vuelva a entrar. Tapada por
 * otra pantalla no pide nada: ya lo hará al volver.
 */
export function useFreshResource<T>(load: () => Promise<T>) {
  const resource = useFocusedResource(load);
  const { reload } = resource;
  const arrivals = useFreshNotices((s) => s.arrivals);
  // Los que llegaron antes de abrir la pantalla ya vienen en su primera carga.
  const known = useRef(arrivals);
  const inFront = useRef(false);
  useFocusEffect(
    useCallback(() => {
      inFront.current = true;
      return () => {
        inFront.current = false;
      };
    }, []),
  );
  useEffect(() => {
    if (known.current === arrivals) return;
    known.current = arrivals;
    if (inFront.current) void reload();
  }, [arrivals, reload]);
  return resource;
}
