import type { Notice } from '@lumen/contracts';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { centerApi } from './api';
import { noticesArrived } from './fresh';

/** Cada cuánto se mira si hay avisos nuevos con la app abierta. */
const POLL_MS = 45_000;

type Dated = Pick<Notice, 'at'>;

/** La fecha más reciente, sin bajar nunca de `from`. */
export const newestOf = (notices: Dated[], from = '') =>
  notices.reduce((max, { at }) => (at > max ? at : max), from);

/**
 * Los avisos posteriores a lo último que se había visto llegar. Se mira la fecha y no cuántos hay:
 * un pilar que falla y vuelve cambia la cuenta sin que haya nada nuevo.
 */
export const freshNotices = <T extends Dated>(notices: T[], unread: number, since: string): T[] =>
  unread > 0 ? notices.filter(({ at }) => at > since).slice(0, unread) : [];

/**
 * Mira al abrir y de vez en cuando qué avisos hay, y entrega los que han llegado desde la última
 * vez. La primera lectura solo fija el punto de partida.
 */
export function useNewNotices(onNew: (notices: Notice[]) => void) {
  const notify = useRef(onNew);
  notify.current = onNew;
  useEffect(() => {
    let alive = true;
    let latest = 0;
    let since: string | null = null;
    const check = async () => {
      if (AppState.currentState !== 'active') return;
      const request = ++latest;
      const { unread, notices } = await centerApi.notices();
      // Ya se ha salido de la cuenta, o hay otra consulta más reciente en camino.
      if (!alive || request !== latest) return;
      const fresh = since === null ? [] : freshNotices(notices, unread, since);
      since = newestOf(notices, since ?? '');
      if (!fresh.length) return;
      noticesArrived();
      notify.current(fresh);
    };
    const run = () => void check().catch(() => undefined);
    run();
    const timer = setInterval(run, POLL_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && run());
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
    };
  }, []);
}
