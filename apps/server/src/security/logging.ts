import { randomUUID } from 'node:crypto';
import type { Params } from 'nestjs-pino';

/**
 * Logs sin datos sensibles (regla de código 5): sin cabeceras de autenticación ni cookies,
 * sin cuerpos de petición, sin parámetros de consulta y con la IP fuera.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.otp',
  '*.code',
  '*.iban',
  '*.dni',
  '*.document',
];

export function loggerParams(level: string, pretty: boolean): Params {
  return {
    pinoHttp: {
      level,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      redact: { paths: REDACT_PATHS, censor: '[oculto]' },
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: String(req.url).split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      customProps: () => ({ service: 'lumen-server' }),
      ...(pretty ? { transport: undefined } : {}),
    },
  };
}
