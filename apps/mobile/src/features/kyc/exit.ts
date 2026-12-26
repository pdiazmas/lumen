import type { Href } from 'expo-router';
import { VERIFIED_PILLARS } from '@/pillars/names';

/**
 * A dónde se vuelve al terminar la verificación: el pilar que la pidió o Inicio. Es una lista
 * cerrada porque el destino llega en la dirección, y un enlace podría poner ahí una pantalla de pago.
 */
export function verificationExit(back: string | undefined): Href {
  const pillar = VERIFIED_PILLARS.find((name) => back === `/${name}`);
  return pillar ? `/${pillar}` : '/inicio';
}
