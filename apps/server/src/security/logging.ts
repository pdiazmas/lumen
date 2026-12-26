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
  '*.iban',
  '*.dni',
  '*.document',
];

/** `pg` no pone código a sus averías más corrientes, solo un mensaje fijo: aquí se lo damos. */
const DATABASE_FAILURES: [message: RegExp, code: string][] = [
  [/^timeout exceeded when trying to connect/, 'DB_CONNECT_TIMEOUT'],
  [/^Connection terminated/, 'DB_CLOSED'],
  [/^Query read timeout/, 'DB_QUERY_TIMEOUT'],
];

export const databaseFailure = (error: Error): string | undefined =>
  DATABASE_FAILURES.find(([message]) => message.test(error.message))?.[1];

/**
 * Lo que se registra de un error: su tipo, su código, el estado que dio el almacén y por dónde pasó.
 * Nunca su mensaje: el de un error de base de datos lleva la consulta con sus valores (lo que alguien
 * escribió, su cuenta).
 */
export function safeError(error: unknown): {
  type: string;
  code?: string;
  status?: number;
  stack?: string;
} {
  if (!(error instanceof Error)) return { type: typeof error };
  const cause = error.cause instanceof Error ? error.cause : undefined;
  const code =
    (cause as { code?: unknown } | undefined)?.code ??
    (error as { code?: unknown }).code ??
    databaseFailure(cause ?? error);
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '));
  return {
    type: cause ? `${error.name} (${cause.name})` : error.name,
    code: typeof code === 'string' ? code : undefined,
    status: (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode,
    stack: frames.slice(0, 12).join('\n'),
  };
}

/**
 * La ruta sin consulta y sin de quién es: los identificadores y los @usuarios dirían a quién mira
 * cada persona (PRI-16).
 */
export const routeOf = (url: string): string =>
  String(url)
    .split('?')[0]!
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id')
    .replace(/\/(profiles|username-availability)\/[^/]+/g, '/$1/:usuario')
    .replace(/\/(identity-verification|passkeys|kyc)\/(?!options\b)[^/]+/g, '/$1/:id');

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
          path: routeOf(req.url),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        // pino-http lo da ya convertido, con el original en `raw`.
        err: (error: { raw?: unknown } | undefined) => safeError(error?.raw ?? error),
      },
      hooks: {
        // Sin un texto propio, pino pondría el mensaje del error, que es justo lo que no se guarda.
        logMethod(args, method) {
          const [about] = args as unknown[];
          const bare = about instanceof Error || (about as { err?: unknown } | null)?.err;
          method.apply(this, bare && typeof args[1] !== 'string' ? [about, 'Error'] : args);
        },
      },
      customProps: () => ({ service: 'lumen-server' }),
      customLogLevel: (_req, res) => (res.statusCode >= 500 ? 'error' : 'info'),
      // pino-http añade un error suyo a cada 5xx; el de verdad ya lo ha apuntado el filtro.
      customErrorObject: (_req, res, _error, val: { responseTime?: number }) => ({
        res,
        responseTime: val.responseTime,
      }),
      ...(pretty ? { transport: undefined } : {}),
    },
  };
}
