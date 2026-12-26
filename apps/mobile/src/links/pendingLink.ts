import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { create } from 'zustand';
import { onSignOut, useSession } from '@/state/session';
import { HOME, resolveLink } from './deepLinks';

/** Lo que abría un enlace sin la sesión iniciada, hasta que se entra o se acaba el alta. Solo en memoria. */
export const usePendingLink = create<{ path: string | null }>(() => ({ path: null }));

const forget = () => usePendingLink.setState({ path: null });
onSignOut(forget);

/**
 * Guarda la pantalla pedida si se llega a ella sin sesión. Solo cuenta con lo que se abre: al cerrar
 * la sesión, la pantalla que se estaba viendo no es un enlace de nadie.
 */
export function useRememberLink(path: string) {
  useEffect(() => {
    if (useSession.getState().status !== 'signedOut') return;
    const link = resolveLink(path);
    if (link !== HOME) usePendingLink.setState({ path: link });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo la pantalla con la que se abre
  }, []);
}

/** Ya dentro de la app, abre una vez lo que se quería ver, con Inicio debajo. */
export function useOpenPendingLink() {
  useEffect(() => {
    const { path } = usePendingLink.getState();
    if (!path) return;
    forget();
    router.push(path as Href);
  }, []);
}
