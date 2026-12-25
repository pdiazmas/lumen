import { IdSchema, type ModerationOrigin, type ModerationTarget } from '@lumen/contracts';

const HOSTS = ['lumen.app', 'www.lumen.app'];

/** Direcciones de la app que llevan a algo concreto; las cortas son las que se comparten. */
const PATHS: readonly [RegExp, ModerationOrigin, ModerationTarget][] = [
  [/^\/(?:p|social\/publicacion)\/([^/]+)$/, 'social', 'publicacion'],
  [/^\/(?:u|social\/perfil)\/([^/]+)$/, 'nucleo', 'cuenta'],
  [/^\/tienda\/producto\/([^/]+)$/, 'tienda', 'producto'],
  [/^\/trabajo\/oferta\/([^/]+)$/, 'trabajo', 'oferta'],
];

export interface LinkedContent {
  origin: ModerationOrigin;
  target: ModerationTarget;
  /** El id del contenido o, si es una cuenta, su nombre de usuario. */
  ref: string;
}

/** A qué contenido de LUMEN apunta una dirección; null si no es de aquí o no lleva a nada concreto. */
export function contentAt(url: string): LinkedContent | null {
  const { protocol, host, pathname } = new URL(url);
  const app = protocol === 'lumen:';
  if (!app && !HOSTS.includes(host)) return null;
  const path = `${app ? `/${host}` : ''}${pathname}`.replace(/\/$/, '');
  for (const [pattern, origin, target] of PATHS) {
    const ref = pattern.exec(path)?.[1];
    if (!ref) continue;
    return target === 'cuenta' || IdSchema.safeParse(ref).success ? { origin, target, ref } : null;
  }
  return null;
}
