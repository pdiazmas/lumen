import type { Account } from '@lumen/contracts';

/** Dónde vive quien no puede usar la app entera: cuenta cerrada, congelada o sin acabar el alta. */
export type LimitedHome = '/cerrada' | '/congelada' | '/usuario';

export function limitedHome(account: Account | null): LimitedHome | null {
  if (account?.status === 'closed') return '/cerrada';
  if (account?.status === 'frozen') return '/congelada';
  return account?.username === null ? '/usuario' : null;
}

/** Ayuda y las decisiones sobre tu cuenta: abiertas siempre, porque el plazo para reclamar corre. */
const ALWAYS = /^\/(ayuda(\/.*)?|seguridad\/denuncias)$/;
/** Dejar de pagar: la suscripción se cobra aunque no se pueda usar la app. */
const PAYING = /^\/ajustes\/plus$/;
/** Llevarse o borrar los datos. Congelada no: quien ha entrado puede tener solo el código. */
const DATA = /^\/privacidad\/(descargar|borrar)$/;

/** Sacar el dinero a otro banco con la cuenta cerrada (EST3-03). */
const MONEY = /^\/banco\/(sacar|transferir)$/;

export const openWhenLimited = (account: Account | null, path: string) =>
  ALWAYS.test(path) ||
  PAYING.test(path) ||
  (!account?.frozenAt && DATA.test(path)) ||
  (account?.status === 'closed' && !account.frozenAt && MONEY.test(path));
