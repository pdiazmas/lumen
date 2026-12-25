import { RequestMethod } from '@nestjs/common';
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { ROUTES } from './openapi';
import { citasAppHarness } from './testing/citas-app';

/** Las tres que `buildOpenApi` escribe aparte y las que solo existen en desarrollo. */
const UNDOCUMENTED = [/^get \/v1\/(health|flags|dev)\b/];

/** `ruta` con su estado, tal y como los declara cada controlador. */
function served(modules: ModulesContainer): Map<string, number> {
  const found = new Map<string, number>();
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
        found.set(`${RequestMethod[method].toLowerCase()} /${url}`, status);
      }
    }
  return found;
}

describe('el contrato OpenAPI (COD-09)', () => {
  const { start, service } = citasAppHarness();

  test('describe todas las rutas del servidor, ninguna más, y con el estado que contestan', async () => {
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
    const routes = [...served(service<ModulesContainer>(ModulesContainer as never))].filter(
      ([route]) => !UNDOCUMENTED.some((pattern) => pattern.test(route)),
    );
    const documented = ROUTES.map(({ method, path, response, status, bytes }) => [
      `${method} ${path}`,
      status ?? (response || bytes ? 200 : 204),
    ]);
    const sorted = (list: unknown[][]) => list.map((route) => route.join(' → ')).sort();
    expect(sorted(documented)).toEqual(sorted(routes));
  });
});
