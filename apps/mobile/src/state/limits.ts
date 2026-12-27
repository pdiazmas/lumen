import type { Account } from '@lumen/contracts';

/** Dónde vive quien no puede usar la app entera: cuenta cerrada, congelada o sin acabar el alta. */
export type LimitedHome = '/cerrada' | '/congelada' | '/usuario';

export function limitedHome(account: Account | null): LimitedHome | null {
  if (account?.status === 'closed') return '/cerrada';
  if (account?.status === 'frozen') return '/congelada';
  return account?.username === null ? '/usuario' : null;
}

/**
 * Ayuda y las decisiones sobre tu cuenta, porque el plazo para reclamar corre, y la cita que puede
 * estar pasando ahora, con el 112: abiertas siempre.
 */
const ALWAYS = /^\/(ayuda(\/.*)?|seguridad\/denuncias|citas\/cita-en-curso)$/;
/** Dejar de pagar: la suscripción se cobra aunque no se pueda usar la app. */
const PAYING = /^\/ajustes\/plus$/;
/** Llevarse o borrar los datos. Congelada no: quien ha entrado puede tener solo el código. */
const DATA = /^\/privacidad\/(descargar|borrar)$/;

/** Con la cuenta cerrada: sacar el dinero a otro banco (EST3-03) y pagar los turnos que debe. */
const MONEY = /^\/(banco\/(sacar|transferir)|trabajo\/pendientes)$/;

export const openWhenLimited = (account: Account | null, path: string) =>
  ALWAYS.test(path) ||
  PAYING.test(path) ||
  (!account?.frozenAt && DATA.test(path)) ||
  (account?.status === 'closed' && !account.frozenAt && MONEY.test(path));
