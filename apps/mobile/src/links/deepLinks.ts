import { compiledPillars } from '@/pillars/registry';

/**
 * Pantallas desde las que se puede pagar o suscribirse. Un enlace nunca lleva a ellas (TRV-17): se
 * abre Inicio y, si se quiere pagar, se llega tocando desde la app.
 */
const PAYMENT_PREFIXES = ['/citas/planes', '/ajustes/plus', '/banco'];

const HOME = '/inicio';

/**
 * Pasos del acceso y del alta: solo tienen sentido seguidos desde la app. Un enlace a uno de ellos
 * abre Inicio (o la bienvenida, sin sesión) y no deja a medias un alta ya hecha.
 */
const ACCESS_STEPS = [
  '/registro',
  '/entrar',
  '/entrar-con-codigo',
  '/codigo',
  '/dos-pasos',
  '/usuario',
  '/passkey',
  '/pilares',
  '/modos',
  '/consentimientos',
  '/recuperar',
];

/** Prefijos cortos de los enlaces públicos (lumen.app/u/marta, lumen.app/p/<id>). */
const SHORT_LINKS: Record<string, { pillar: 'social'; to: (id: string) => string }> = {
  u: { pillar: 'social', to: (user) => `/social/perfil/${user}` },
  p: { pillar: 'social', to: (id) => `/social/publicacion/${id}` },
};

/**
 * Traduce la ruta de un enlace (lumen://… o https://lumen.app/…) a una pantalla de la app. Lleva a
 * Inicio si el enlace apunta a un pago, a un paso del acceso o a un pilar que no está en este binario.
 */
export function resolveLink(path: string): string {
  // En https:// lo primero es el dominio; en lumen:// ya es la ruta.
  const withoutOrigin = path.replace(/^https?:\/\/[^/]*/i, '').replace(/^[a-z]+:\/\//i, '');
  const clean = `/${withoutOrigin.replace(/^\/+/, '').replace(/[?#].*$/, '')}`;
  // Los parámetros (lugar?nombre=…) se conservan; el fragmento no lo usa ninguna pantalla.
  const query = /\?[^#]*/.exec(withoutOrigin)?.[0] ?? '';
  const under = (p: string) => clean === p || clean.startsWith(`${p}/`);
  if (PAYMENT_PREFIXES.some(under) || ACCESS_STEPS.some(under)) return HOME;
  const [, prefix = '', id] = clean.split('/');
  const short = SHORT_LINKS[prefix];
  if (short && id) return compiledPillars().includes(short.pillar) ? short.to(id) : HOME;
  return clean + query;
}
