import type { Href } from 'expo-router';

/**
 * A dónde se vuelve al terminar la verificación: la pantalla que la pidió (por ejemplo Citas) o
 * Inicio. Solo rutas internas de la app, para que un enlace no pueda llevar fuera.
 */
export function verificationExit(back: string | undefined): Href {
  return back && /^\/[a-z][a-z/-]*$/.test(back) ? (back as Href) : '/inicio';
}
