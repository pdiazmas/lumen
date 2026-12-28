import { IdSchema, type ModerationOrigin, type ModerationTarget } from '@lumen/contracts';

const HOSTS: readonly string[] = ['lumen.app', 'www.lumen.app'];

/** Direcciones de la app que llevan a algo concreto; las cortas son las que se comparten. */
const PATHS: readonly [RegExp, ModerationOrigin, ModerationTarget][] = [
  [/^\/(?:p|social\/publicacion)\/([^/]+)$/, 'social', 'publicacion'],
  [/^\/(?:u|social\/perfil)\/([^/]+)$/, 'nucleo', 'cuenta'],
  [/^\/tienda\/producto\/([^/]+)$/, 'tienda', 'producto'],
  [/^\/comida\/(?:restaurante|resenas|plato|reservar)\/([^/]+)$/, 'comida', 'local'],
  [/^\/comida\/lista\/([^/]+)$/, 'comida', 'lista'],
  // Una tienda o una empresa no se retiran: responde quien las lleva.
  [/^\/tienda\/tiendas\/([^/]+)$/, 'tienda', 'tienda'],
  [/^\/trabajo\/empresa\/([^/]+)$/, 'trabajo', 'cuenta'],
  [/^\/trabajo\/oferta\/([^/]+)$/, 'trabajo', 'oferta'],
];

export interface LinkedContent {
  origin: ModerationOrigin;
  target: ModerationTarget;
  /** El id del contenido o, si es una cuenta (`nucleo`), su nombre de usuario. */
  ref: string;
}

/**
 * A qué contenido de LUMEN apunta una dirección; null si no es de aquí o no lleva a nada concreto.
 * `webHosts` son los dominios donde se sirve la web, además del de los enlaces compartidos.
 */
export function contentAt(url: string, webHosts: readonly string[] = []): LinkedContent | null {
  const { protocol, host, pathname } = new URL(url);
  const app = protocol === 'lumen:';
  if (!app && !HOSTS.includes(host) && !webHosts.includes(host)) return null;
  const path = `${app ? `/${host}` : ''}${pathname}`.replace(/\/$/, '');
  for (const [pattern, origin, target] of PATHS) {
    const ref = pattern.exec(path)?.[1];
    if (!ref) continue;
    // Los nombres de usuario van en minúsculas; quien avisa puede escribirlo con @ o mayúsculas.
    if (origin === 'nucleo')
      return { origin, target, ref: ref.replace(/^(@|%40)/, '').toLowerCase() };
    return IdSchema.safeParse(ref).success ? { origin, target, ref } : null;
  }
  return null;
}
