import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { create } from 'zustand';
import { onSignOut, useSession } from '@/state/session';
import { resumeAt } from '@/state/onboarding';
import { HOME, resolveLink } from './deepLinks';

/** Lo que abría un enlace sin la sesión iniciada, hasta que se entra o se acaba el alta. Solo en memoria. */
export const usePendingLink = create<{ path: string | null }>(() => ({ path: null }));

const forget = () => usePendingLink.setState({ path: null });
onSignOut(forget);

const remember = (path: string) => {
  const link = resolveLink(path);
  if (link.split('?')[0] !== HOME) usePendingLink.setState({ path: link });
};

/**
 * Guarda la pantalla pedida si se llega a ella sin sesión. Solo cuenta con lo que se abre: al cerrar
 * la sesión, la pantalla que se estaba viendo no es un enlace de nadie.
 */
export function useRememberLink(path: string) {
  useEffect(() => {
    if (useSession.getState().status !== 'signedOut') return;
    remember(path);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo la pantalla con la que se abre
  }, []);
}

/** Un enlace no salta el alta (NUC-02): si quedó a medias, se sigue por donde iba y se abre al acabar. */
export function useFinishSignupFirst(signedIn: boolean, path: string) {
  useEffect(() => {
    if (!signedIn) return undefined;
    let alive = true;
    void resumeAt().then((step) => {
      if (!alive || step === HOME) return;
      remember(path);
      router.replace(step);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al entrar en la app
  }, [signedIn]);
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
