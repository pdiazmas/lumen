import type { Href } from 'expo-router';

/** Las pantallas que piden verificarse antes de seguir. */
const EXITS = [
  '/banco',
  // Se abrió para poder pagar: lleva flecha para volver a la compra.
  '/banco?volver=1',
  '/citas',
  '/comida/abrir',
  '/tienda/vender',
  '/trabajo',
  '/trabajo/alertas',
  '/trabajo/candidaturas',
  '/trabajo/empresas',
  '/trabajo/perfil',
] as const satisfies Href[];

/**
 * A dónde se vuelve al terminar la verificación: la pantalla que la pidió o Inicio. Es una lista
 * cerrada porque el destino llega en la dirección, y un enlace podría poner ahí una pantalla de pago.
 */
export const verificationExit = (back: string | undefined): Href =>
  EXITS.find((exit) => exit === back) ?? '/inicio';
