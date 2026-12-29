import { RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { ModulesContainer } from '@nestjs/core';
import { ROUTES } from './openapi';
import { HEADERS, QUERIES } from './openapi-queries';
import { ZodPipe } from './security/validation';
import { citasAppHarness } from './testing/citas-app';

/**
 * Las tres que `buildOpenApi` escribe aparte, las que solo existen en desarrollo y la vuelta desde la
 * página de pago, que la abre el navegador y no la app.
 */
const UNDOCUMENTED = [/^get \/v1\/(health|flags|dev|tienda\/provider-return)\b/];

interface Served {
  status: number;
  /** El esquema con el que valida lo que va detrás de `?`. */
  query?: unknown;
  /** Las cabeceras que lee por su nombre. */
  headers: string[];
}

/** Lo que recibe el método de un controlador, según sus decoradores. */
function argumentsOf(controller: object, method: string): Omit<Served, 'status'> {
  const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, method) ?? {}) as Record<
    string,
    { data?: string; pipes?: unknown[] }
  >;
  const of = (type: RouteParamtypes) =>
    Object.entries(args).flatMap(([key, arg]) => (key.startsWith(`${type}:`) ? [arg] : []));
  const [pipe] = of(RouteParamtypes.QUERY).flatMap(({ pipes }) => pipes ?? []);
  return {
    query: pipe instanceof ZodPipe ? pipe.schema : pipe,
    headers: of(RouteParamtypes.HEADERS).map(({ data }) => String(data).toLowerCase()),
  };
}

/** Cada ruta, tal y como la declara su controlador. */
function served(modules: ModulesContainer): Map<string, Served> {
  const found = new Map<string, Served>();
  for (const module of modules.values())
    for (const { metatype } of module.controllers.values()) {
      const base = Reflect.getMetadata(PATH_METADATA, metatype!) as string;
      const prototype = metatype!.prototype as Record<string, object>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const method = Reflect.getMetadata(METHOD_METADATA, prototype[name]!) as
          RequestMethod | undefined;
        if (method === undefined) continue;
        const path = Reflect.getMetadata(PATH_METADATA, prototype[name]!) as string;
        const url = [base, path]
          .flatMap((part) => part.split('/'))
          .filter(Boolean)
          .join('/')
          .replace(/:(\w+)/g, '{$1}');
        const status =
          (Reflect.getMetadata(HTTP_CODE_METADATA, prototype[name]!) as number | undefined) ??
          (method === RequestMethod.POST ? 201 : 200);
        found.set(`${RequestMethod[method].toLowerCase()} /${url}`, {
          status,
          ...argumentsOf(metatype!, name),
        });
      }
    }
  return found;
}

describe('el contrato OpenAPI (COD-09)', () => {
  const { start, service } = citasAppHarness();

  test('describe todas las rutas del servidor, ninguna más, con su estado y lo que admiten', async () => {
    await start('', {
      moderation: true,
      support: true,
      analytics: true,
      social: true,
      messaging: true,
      banco: true,
      comida: true,
      tienda: true,
      trabajo: true,
    });
    const all = served(service<ModulesContainer>(ModulesContainer as never));
    const routes = [...all].filter(
      ([route]) => !UNDOCUMENTED.some((pattern) => pattern.test(route)),
    );
    const documented = ROUTES.map(({ method, path, response, status, bytes }) => [
      `${method} ${path}`,
      status ?? (response || bytes ? 200 : 204),
    ]);
    const sorted = (list: unknown[][]) => list.map((route) => route.join(' → ')).sort();
    expect(sorted(documented)).toEqual(
      sorted(routes.map(([route, { status }]) => [route, status])),
    );
    // Lo que va en la dirección y en las cabeceras (CON-10).
    const wrong = [...all].filter(
      ([route, { query, headers }]) =>
        query !== QUERIES[route] ||
        String(headers) !== String(Object.keys(HEADERS[route]?.shape ?? {})),
    );
    expect(wrong.map(([route]) => route)).toEqual([]);
  });
});
