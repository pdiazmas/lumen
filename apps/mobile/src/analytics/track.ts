import {
  ANALYTICS_BATCH_MAX,
  type AnalyticsArea,
  type AnalyticsEvent,
  type AnalyticsEventName,
} from '@lumen/contracts';
import { AppState } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { authedRequest, useSession } from '@/state/session';

/** Los eventos esperan este tiempo para salir juntos. */
const FLUSH_DELAY_MS = 30_000;

let queue: AnalyticsEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let consent: Promise<boolean> | null = null;

/** Se pregunta una vez por sesión; cambiar la decisión lo vuelve a preguntar (NUC-24). */
export function analyticsAllowed(): Promise<boolean> {
  consent ??= privacyApi
    .consents()
    .then((all) => all.some((c) => c.purpose === 'analytics' && c.granted))
    .catch(() => false);
  return consent;
}

/** Envía la cola si la persona aceptó la analítica; si no, la descarta sin salir del móvil. */
export async function flushAnalytics(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const events = queue;
  queue = [];
  if (events.length === 0 || useSession.getState().status !== 'signedIn') return;
  if (!(await analyticsAllowed())) return;
  await authedRequest('/v1/events', { method: 'POST', body: { events } }).catch(() => undefined);
}

/**
 * Anota un evento de la lista cerrada (TRV-12). Nada identifica a la persona: solo el nombre, el
 * pilar y, en un recorrido cruzado, el pilar de destino.
 */
export function track(name: AnalyticsEventName, area: AnalyticsArea, to?: AnalyticsArea): void {
  queue.push(to ? { name, area, to } : { name, area });
  if (queue.length >= ANALYTICS_BATCH_MAX) void flushAnalytics();
  else timer ??= setTimeout(() => void flushAnalytics(), FLUSH_DELAY_MS);
}

/** Para encadenar tras una petición que salió bien: `.then(counted('plus.suscrito', 'nucleo'))`. */
export const counted =
  (name: AnalyticsEventName, area: AnalyticsArea) =>
  <T>(value: T): T => {
    track(name, area);
    return value;
  };

/** Olvida la decisión guardada; la próxima salida pregunta otra vez. */
export function forgetAnalyticsConsent(): void {
  consent = null;
}

useSession.subscribe((state, previous) => {
  if (state.status === previous.status) return;
  queue = [];
  forgetAnalyticsConsent();
});

AppState.addEventListener('change', (state) => {
  if (state === 'background') void flushAnalytics();
});
