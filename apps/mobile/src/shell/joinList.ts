import type { TFunction } from 'i18next';

/**
 * «Laia, Carla y Marta» con la conjunción del idioma de la app. Hermes no trae Intl.ListFormat,
 * así que se une a mano con `common.and`.
 */
export function joinList(items: readonly string[], t: TFunction): string {
  if (items.length < 2) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${t('common.and')} ${items.at(-1)}`;
}
