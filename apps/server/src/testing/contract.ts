import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Express, Response } from 'express';
import { ROUTES } from '../openapi';

/** La ruta tal y como está en el contrato: Express escribe `:id` y OpenAPI `{id}`. */
const routeKey = (method: string, path: string) =>
  `${method.toLowerCase()} ${path.replace(/:(\w+)/g, '{$1}')}`;
const CONTRACT = new Map(ROUTES.map((route) => [routeKey(route.method, route.path), route]));
/** Las tres que `buildOpenApi` escribe a mano y las que solo existen en desarrollo. */
const OUTSIDE = /^get \/v1\/(health|flags|dev)\b/;

/**
 * Compara cada respuesta correcta en JSON con lo que promete el contrato y devuelve las que no
 * cuadran: una ruta sin apuntar, otro estado, o un campo de más o de menos que rompería la app.
 */
export function watchContract(app: NestExpressApplication): ReadonlySet<string> {
  const mismatches = new Set<string>();
  const express = app.getHttpAdapter().getInstance() as Express;
  const { json } = express.response;
  express.response.json = function (this: Response, body: unknown) {
    const { req, statusCode } = this;
    const key = routeKey(req.method, String(req.route?.path));
    if (req.route && statusCode < 400 && !OUTSIDE.test(key)) {
      const problem = compare(key, statusCode, body);
      if (problem) mismatches.add(`${key}: ${problem}`);
    }
    return json.call(this, body);
  };
  return mismatches;
}

function compare(key: string, status: number, body: unknown): string | null {
  const route = CONTRACT.get(key);
  if (!route) return 'no está en el contrato';
  if (!route.response) return 'el contrato dice que no contesta nada';
  const promised = route.status ?? 200;
  if (status !== promised) return `contesta ${status} y promete ${promised}`;
  const parsed = route.response.safeParse(JSON.parse(JSON.stringify(body)));
  if (parsed.success) return null;
  return parsed.error.issues
    .slice(0, 3)
    .map(({ path, message }) => `${path.join('.')} ${message}`)
    .join('; ');
}
