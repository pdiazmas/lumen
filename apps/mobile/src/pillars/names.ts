import type { TFunction } from 'i18next';
import { compiledPillars, type AppPillar } from './registry';

/** Pilares que exigen la identidad verificada (NUC-06). */
export const VERIFIED_PILLARS: readonly AppPillar[] = ['banco', 'trabajo', 'citas'];

/**
 * Los pilares de este binario como lista para un texto («Social y Citas»): la versión de prueba no
 * nombra los pilares que no lleva (TRV-18).
 */
export function pillarList(t: TFunction, only?: readonly AppPillar[]): string {
  const names = compiledPillars()
    .filter((p) => !only || only.includes(p))
    .map((p) => t(`nav.${p}`));
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${t('common.and')} ${names.at(-1)}`;
}
