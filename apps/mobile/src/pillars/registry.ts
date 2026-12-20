import type { IconName } from '@lumen/ui';

/** Pilares de la app (sin el Panel de empresas, que es web). Orden de la barra inferior (TRV-01). */
export const APP_PILLARS = ['social', 'banco', 'trabajo', 'citas', 'comida'] as const;
export type AppPillar = (typeof APP_PILLARS)[number];

export const PILLAR_ICONS: Record<AppPillar, IconName> = {
  social: 'social',
  banco: 'banco',
  trabajo: 'trabajo',
  citas: 'citas',
  comida: 'comida',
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
