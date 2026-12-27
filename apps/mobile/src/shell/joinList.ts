import type { TFunction } from 'i18next';

/** Ante el sonido «i», en castellano la «y» es «e»: «Marta e Irene», pero «cal y hielo». */
const STARTS_WITH_I = /^h?[ií](?![aeou])/i;

/**
 * «Laia, Carla y Marta» con la conjunción del idioma de la app. Hermes no trae Intl.ListFormat,
 * así que se une a mano con `common.and`.
 */
export function joinList(items: readonly string[], t: TFunction): string {
  if (items.length < 2) return items[0] ?? '';
  const last = items.at(-1)!;
  const and = t(STARTS_WITH_I.test(last) ? 'common.andBeforeI' : 'common.and');
  return `${items.slice(0, -1).join(', ')} ${and} ${last}`;
}
