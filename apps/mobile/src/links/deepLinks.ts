import { compiledPillars } from '@/pillars/registry';

/**
 * Pantallas desde las que se puede pagar o suscribirse. Un enlace nunca lleva a ellas (TRV-17): se
 * abre Inicio y, si se quiere pagar, se llega tocando desde la app.
 */
const PAYMENT_PREFIXES = [
  '/citas/planes',
  '/ajustes/plus',
  '/banco',
  '/tienda/carrito',
  '/tienda/comprar',
];

/**
 * Pantallas que la app abre sola según el estado de la cuenta. Abiertas por un enlace mienten («tu
 * cuenta está congelada») y sirven de gancho para una estafa; el mapa de rutas es de desarrollo.
 */
const INTERNAL = ['/congelada', '/cerrada', '/reactivar', '/_sitemap'];

export const HOME = '/inicio';

/** Un enlace de la propia app: se abre dentro, con los mismos vetos que si llegara de fuera. */
export const isOwnLink = (url: string) => /^(lumen:\/\/|https:\/\/lumen\.app(\/|$))/i.test(url);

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
  u: { pillar: 'social', to: (user) => `/social/perfil/${user.replace(/^@/, '')}` },
  p: { pillar: 'social', to: (id) => `/social/publicacion/${id}` },
};

// eslint-disable-next-line no-control-regex -- justo lo que hay que rechazar
const UNSAFE = /[%?#\u0000-\u001F\u007F]/;

/**
 * Deja la ruta como la entenderá el navegador de la app antes de compararla: descodificada, sin
 * grupos «(pilares)» ni barras repetidas. Así no hay otra forma de escribir una pantalla vetada.
 * null si no se puede leer, intenta subir de carpeta o lleva caracteres de control: el navegador
 * quita tabuladores y saltos de línea, y «ban%09co» acabaría siendo «banco» después del veto.
 */
function normalize(path: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const segments = decoded.split(/[/\\]+/).filter((s) => s && !/^\(.*\)$/.test(s));
  if (segments.some((s) => s === '.' || s === '..' || UNSAFE.test(s))) return null;
  return `/${segments.join('/')}`;
}

/**
 * Traduce la ruta de un enlace (lumen://… o https://lumen.app/…) a una pantalla de la app. Lleva a
 * Inicio si el enlace apunta a un pago, a un paso del acceso o a un pilar que no está en este binario.
 */
export function resolveLink(path: string): string {
  // En https:// lo primero es el dominio; en lumen:// ya es la ruta.
  const withoutOrigin = path.replace(/^https?:\/\/[^/]*/i, '').replace(/^[a-z]+:\/\//i, '');
  const clean = normalize(withoutOrigin.replace(/[?#].*$/, ''));
  if (clean === null) return HOME;
  // Los parámetros (lugar?nombre=…) se conservan; el fragmento no lo usa ninguna pantalla.
  const query = /\?[^#]*/.exec(withoutOrigin)?.[0] ?? '';
  // Se compara sin mayúsculas: las rutas de la app no las distinguen.
  const lower = clean.toLowerCase();
  const under = (p: string) => lower === p || lower.startsWith(`${p}/`);
  if ([...PAYMENT_PREFIXES, ...ACCESS_STEPS, ...INTERNAL].some(under)) return HOME;
  const [, prefix = '', id] = clean.split('/');
  const short = SHORT_LINKS[prefix.toLowerCase()];
  if (short && id) return compiledPillars().includes(short.pillar) ? short.to(id) : HOME;
  return clean + query;
}
