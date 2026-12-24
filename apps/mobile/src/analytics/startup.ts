import { track } from './track';

/** NFR-04: la app arranca en menos de 2 s en un móvil de gama media. */
export const STARTUP_BUDGET_MS = 2000;

/** Este módulo se importa el primero en `_layout`: marca cuándo empieza a cargar la app. */
const startedAt = performance.now();
let reported = false;

/**
 * Anota una vez por arranque si la primera pantalla llegó dentro del objetivo. Sin la cifra exacta
 * ni nada de la persona: solo cuenta arranques rápidos y lentos por día (TRV-12, NUC-24).
 */
export function reportStartup(now = performance.now()): void {
  if (reported) return;
  reported = true;
  const fast = now - startedAt < STARTUP_BUDGET_MS;
  track(fast ? 'app.arranque-rapido' : 'app.arranque-lento', 'nucleo');
}
