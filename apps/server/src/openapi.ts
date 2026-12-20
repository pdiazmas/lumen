import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  extendZodWithOpenApi,
} from '@asteasolutions/zod-to-openapi';
import { ErrorResponseSchema, HealthResponseSchema } from '@lumen/contracts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { EnabledPillarsResponseSchema } from './flags/flags.controller';

extendZodWithOpenApi(z);

/** Documento OpenAPI generado desde los esquemas de packages/contracts. */
export function buildOpenApi() {
  const registry = new OpenAPIRegistry();
  const error = { content: { 'application/json': { schema: ErrorResponseSchema } } };
  registry.registerPath({
    method: 'get',
    path: '/v1/health',
    summary: 'Comprobación de vida',
    responses: {
      200: { description: 'OK', content: { 'application/json': { schema: HealthResponseSchema } } },
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/v1/flags/pillars',
    summary: 'Pilares activos para el contexto actual (TRV-18)',
    responses: {
      200: {
        description: 'OK',
        content: { 'application/json': { schema: EnabledPillarsResponseSchema } },
      },
      429: { description: 'Demasiadas peticiones', ...error },
    },
  });
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'LUMEN API', version: '0.0.0' },
    servers: [{ url: 'http://localhost:3000' }],
  });
}

if (require.main === module) {
  const out = join(__dirname, '../../../docs/api');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'openapi.json'), `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
  process.stdout.write('docs/api/openapi.json generado\n');
}
