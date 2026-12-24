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

/**
 * Lo que se registra de un error: su tipo, su código y por dónde pasó. Nunca su mensaje: el de un
 * error de base de datos lleva la consulta con sus valores (lo que alguien escribió, su cuenta).
 */
export function safeError(error: unknown): { type: string; code?: string; stack?: string } {
  if (!(error instanceof Error)) return { type: typeof error };
  const cause = error.cause instanceof Error ? error.cause : undefined;
  const code =
    (cause as { code?: unknown } | undefined)?.code ?? (error as { code?: unknown }).code;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '));
  return {
    type: cause ? `${error.name} (${cause.name})` : error.name,
    code: typeof code === 'string' ? code : undefined,
    stack: frames.slice(0, 12).join('\n'),
  };
}

/** Los ids de las rutas de Citas no se registran: dirían a quién mira o denuncia cada persona. */
const CITAS_IDS = /(?<=^\/v1\/citas\/.*)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;

/** Ruta de una petición para el registro, sin la consulta. */
export const loggedPath = (url: string) => String(url).split('?')[0]!.replace(CITAS_IDS, ':id');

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
          path: loggedPath(req.url),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        err: safeError,
      },
      customProps: () => ({ service: 'lumen-server' }),
      ...(pretty ? { transport: undefined } : {}),
    },
  };
}
