import { CROSSING_PURPOSES, MODES, sellsPlans, type ModeKey } from '@lumen/contracts';
import type { IconName } from '@lumen/ui';

/** Pilares de la app (sin el Panel de empresas, que es web). Orden de la barra inferior (TRV-01). */
export const APP_PILLARS = ['social', 'banco', 'trabajo', 'citas', 'comida', 'tienda'] as const;
export type AppPillar = (typeof APP_PILLARS)[number];

export const PILLAR_ICONS: Record<AppPillar, IconName> = {
  social: 'social',
  banco: 'banco',
  trabajo: 'trabajo',
  citas: 'citas',
  comida: 'comida',
  tienda: 'tienda',
};

/**
 * Pilares compilados en este binario. metro.config.js inyecta la lista a partir de LUMEN_PILLARS
 * y sustituye el código de los demás por src/pillars/disabled.tsx (TRV-18).
 */
export function parseCompiledPillars(raw: string | undefined): AppPillar[] {
  if (!raw) return [...APP_PILLARS];
  const list = raw.split(',').map((p) => p.trim());
  return APP_PILLARS.filter((p) => list.includes(p));
}

export function compiledPillars(): AppPillar[] {
  return parseCompiledPillars(process.env.EXPO_PUBLIC_LUMEN_PILLARS);
}

export function isCompiled(pillar: AppPillar): boolean {
  return compiledPillars().includes(pillar);
}

/** Si esta edición vende LUMEN Plus y los planes de Citas (D-282). */
export const hasPlans = (): boolean => sellsPlans(compiledPillars());

type Crossing = (typeof CROSSING_PURPOSES)[number];

/** Pilares que necesita cada modo (NUC-09) y cada cruce entre modos (NUC-10). */
const MODE_PILLARS: Record<ModeKey, AppPillar[]> = {
  social: ['social'],
  dating: ['citas'],
  work: ['trabajo'],
};
const CROSSING_PILLARS: Record<Crossing, AppPillar[]> = {
  cross_orders_food: ['comida'],
};

/** Modos de los pilares de este binario: en test y main no se ofrece el de Trabajo (TRV-18). */
export function compiledModes(): ModeKey[] {
  return MODES.filter((mode) => MODE_PILLARS[mode].every(isCompiled));
}

export function compiledCrossings(): Crossing[] {
  return CROSSING_PURPOSES.filter((purpose) => CROSSING_PILLARS[purpose].every(isCompiled));
}
