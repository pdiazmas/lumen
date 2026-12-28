import type { TFunction } from 'i18next';
import { joinList } from '@/shell/joinList';
import { compiledPillars, isCompiled, type AppPillar } from './registry';

/** Pilares que exigen la identidad verificada (NUC-06). */
export const VERIFIED_PILLARS: readonly AppPillar[] = ['banco', 'trabajo', 'citas'];

/** Para qué sirve verificarse en este binario: esos pilares y, si está la Tienda, vender en ella. */
export function verifiedUses(t: TFunction): string {
  const names = compiledPillars()
    .filter((p) => VERIFIED_PILLARS.includes(p))
    .map((p) => t(`nav.${p}`));
  return joinList(isCompiled('tienda') ? [...names, t('kyc.selling')] : names, t);
}

/**
 * Los pilares de este binario como lista para un texto («Social y Citas»): la versión de prueba no
 * nombra los pilares que no lleva (TRV-18).
 */
export function pillarList(t: TFunction, only?: readonly AppPillar[]): string {
  const names = compiledPillars()
    .filter((p) => !only || only.includes(p))
    .map((p) => t(`nav.${p}`));
  return joinList(names, t);
}
