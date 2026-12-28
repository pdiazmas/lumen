import { API_URL } from './api';

/**
 * CSP estricta con nonce en cada petición (SEC-21): solo scripts propios de esta respuesta,
 * conexiones solo al servidor de LUMEN, nada de marcos ni formularios externos.
 */
export function contentSecurityPolicy(nonce: string, dev = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // `blob:`: las fotos y los vídeos denunciados se piden con la sesión y se pintan desde memoria.
    "img-src 'self' data: blob:",
    'media-src blob:',
    "font-src 'self'",
    `connect-src 'self' ${API_URL}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
