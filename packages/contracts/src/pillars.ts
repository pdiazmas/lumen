import { z } from 'zod';

/** Los seis pilares más el Panel de empresas. El orden es el de la barra inferior (TRV-01). */
export const PILLARS = [
  'social',
  'banco',
  'trabajo',
  'citas',
  'comida',
  'tienda',
  'empresas',
] as const;
export const PillarSchema = z.enum(PILLARS);
export type Pillar = z.infer<typeof PillarSchema>;
/** Los que se pueden poner en pausa: Empresas no tiene rutas propias, va en Trabajo, Comida y Tienda. */
export const PausablePillarSchema = PillarSchema.exclude(['empresas']);

/**
 * Lee LUMEN_PILLARS ("social,tienda", "all" o vacío = todos). Rechaza nombres desconocidos
 * para que un error de escritura no encienda ni apague un pilar sin querer.
 */
export function parsePillarList(raw: string | undefined | null): Pillar[] {
  const value = (raw ?? '').trim();
  if (value === '' || value === 'all') return [...PILLARS];
  const list = value
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const unknown = list.filter((p) => !(PILLARS as readonly string[]).includes(p));
  if (unknown.length)
    throw new Error(`LUMEN_PILLARS contiene pilares desconocidos: ${unknown.join(', ')}`);
  return PILLARS.filter((p) => list.includes(p));
}
