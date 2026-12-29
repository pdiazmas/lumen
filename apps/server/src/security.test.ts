import { Controller, Get, Logger, Post } from '@nestjs/common';
import {
  APP_CONTRACT,
  APP_CONTRACT_HEADER,
  OLDEST_APP_CONTRACT,
  PANEL_CONTRACT,
  PANEL_CONTRACT_HEADER,
} from '@lumen/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { inspect } from 'node:util';
import request from 'supertest';
import { z } from 'zod';
import { loadConfig } from './config';
import { createApp } from './create-app';
import type { AuthVerifier } from './security/auth';
import { AllowUnverified, NeedsPillar, PillarRoute } from './security/decorators';
import { ZodBody } from './security/validation';
import { REDACT_PATHS, safeError } from './security/logging';
import { buildOpenApi } from './openapi';

const NoteSchema = z.object({ text: z.string().min(1).max(500) }).strict();

@Controller('v1/test/notes')
class NotesController {
  @Get()
  list() {
    return { items: [] };
  }
  @Post()
  create(@ZodBody(NoteSchema) body: z.infer<typeof NoteSchema>) {
    return { ok: true, length: body.text.length };
  }
  @Get('bote')
  @NeedsPillar('banco')
  pot() {
    return { ok: true };
  }
  @Get('boom')
  boom() {
    throw new Error('detalle interno secreto: SELECT * FROM users');
  }
  @Get('sin-base')
  down() {
    throw Object.assign(new Error('connect'), { code: 'ECONNREFUSED' });
  }
}

@PillarRoute('banco')
@Controller('v1/banco/test')
class BancoController {
  @Get()
  get() {
    return { ok: true };
  }

  @Get('estado')
  @AllowUnverified()
  status() {
    return { ok: true };
  }
}

const TOKEN = 'token-de-prueba-0123456789';
const verifier: AuthVerifier = {
  verify: async (t) => (t === TOKEN ? { accountId: 'u1', sessionId: 's1' } : null),
};

async function make(env: Record<string, string> = {}): Promise<NestExpressApplication> {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', ...env });
  return createApp({ config, verifier, extraControllers: [NotesController, BancoController] });
}

describe('Base de seguridad del servidor', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await make({
      LUMEN_PILLARS: 'social,tienda',
      RATE_LIMIT_PER_MINUTE: '1000',
      BODY_LIMIT: '1kb',
    });
  });
  afterAll(() => app.close());

  test('la comprobación de vida es pública y lleva cabeceras seguras', async () => {
    const res = await request(app.getHttpServer()).get('/v1/health').expect(200);
    expect(res.body).toEqual({
      status: 'ok',
      version: expect.any(String),
      pillars: ['social', 'tienda'],
    });
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toContain('max-age=63072000');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('denegar por defecto: sin token, 401 genérico (SEC-11)', async () => {
    const res = await request(app.getHttpServer()).get('/v1/test/notes').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('un token no válido o mal formado se rechaza', async () => {
    await request(app.getHttpServer())
      .get('/v1/test/notes')
      .set('Authorization', 'Bearer token-falso-0000000000')
      .expect(401);
    await request(app.getHttpServer())
      .get('/v1/test/notes')
      .set('Authorization', 'Basic abc')
      .expect(401);
  });

  test('con token válido se accede', async () => {
    await request(app.getHttpServer())
      .get('/v1/test/notes')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);
  });

  test('validación estricta: campos desconocidos rechazados (SEC-12)', async () => {
    const auth = { Authorization: `Bearer ${TOKEN}` };
    await request(app.getHttpServer())
      .post('/v1/test/notes')
      .set(auth)
      .send({ text: 'hola' })
      .expect(201);
    const res = await request(app.getHttpServer())
      .post('/v1/test/notes')
      .set(auth)
      .send({ text: 'hola', admin: true })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    await request(app.getHttpServer())
      .post('/v1/test/notes')
      .set(auth)
      .send({ text: '' })
      .expect(400);
  });

  test('JSON roto y cuerpo demasiado grande con error genérico', async () => {
    const auth = { Authorization: `Bearer ${TOKEN}` };
    const broken = await request(app.getHttpServer())
      .post('/v1/test/notes')
      .set(auth)
      .set('Content-Type', 'application/json')
      .send('{"text":')
      .expect(400);
    expect(broken.body.error.code).toBe('BAD_REQUEST');
    const big = await request(app.getHttpServer())
      .post('/v1/test/notes')
      .set(auth)
      .send({ text: 'x'.repeat(5000) })
      .expect(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('los errores internos no filtran detalles (regla de código 10)', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const res = await request(app.getHttpServer())
      .get('/v1/test/notes/boom')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(500);
    expect(res.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toContain('SELECT');
    // Tampoco en el registro del servidor (AUD-96).
    expect(log).toHaveBeenCalledTimes(1);
    expect(inspect(log.mock.calls, { depth: 5 })).not.toContain('SELECT');
    log.mockRestore();
  });

  test('una app demasiado vieja recibe un aviso claro; el panel y la web, sin versión, pasan', async () => {
    const health = () => request(app.getHttpServer()).get('/v1/health');
    await health().expect(200);
    await health().set(APP_CONTRACT_HEADER, String(APP_CONTRACT)).expect(200);
    const res = await health()
      .set(APP_CONTRACT_HEADER, String(OLDEST_APP_CONTRACT - 1))
      .expect(426);
    expect(res.body.error.code).toBe('APP_OUTDATED');
  });

  test('un panel de otra versión lo sabe a la primera, también si es más nuevo (SOL-01)', async () => {
    const team = (contract: number) =>
      request(app.getHttpServer()).get('/v1/admin/me').set(PANEL_CONTRACT_HEADER, String(contract));
    for (const other of [PANEL_CONTRACT - 1, PANEL_CONTRACT + 1]) await team(other).expect(426);
    expect((await team(PANEL_CONTRACT)).status).not.toBe(426);
  });

  test('las rutas de un pilar apagado no existen, ni siquiera con token (TRV-18)', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/banco/test')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(404);
    expect(res.body.error.code).toBe('PILLAR_DISABLED');
    await request(app.getHttpServer()).get('/v1/banco/test').expect(404);
    // Ni lo de otro pilar que cuenta con él (D-184).
    await request(app.getHttpServer()).get('/v1/test/notes/bote').expect(404);
  });

  test('pilares activos públicos', async () => {
    const res = await request(app.getHttpServer()).get('/v1/flags/pillars').expect(200);
    expect(res.body).toEqual({ pillars: ['social', 'tienda'] });
  });

  test('una ruta desconocida da 404 genérico', async () => {
    const res = await request(app.getHttpServer()).get('/v1/no-existe').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  test('CORS cerrado por defecto', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/health')
      .set('Origin', 'https://malo.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('el panel lee también los rechazos de antes de llegar a la ruta (CON-08)', async () => {
    const origin = 'https://panel.example';
    const panel = await make({
      CORS_ORIGINS: origin,
      BODY_LIMIT: '1kb',
      RATE_LIMIT_PER_MINUTE: '1',
    });
    const send = (text: string) =>
      request(panel.getHttpServer())
        .post('/v1/test/notes')
        .set({ Authorization: `Bearer ${TOKEN}`, Origin: origin })
        .send({ text });
    const big = await send('a'.repeat(2_000)).expect(413);
    await send('hola');
    const busy = await send('hola').expect(429);
    for (const { headers } of [big, busy])
      expect(headers['access-control-allow-origin']).toBe(origin);
    expect(busy.headers['access-control-expose-headers']).toBe('Retry-After');
    await panel.close();
  });

  test('el panel entra desde su propio origen, sin apuntarlo también en CORS_ORIGINS', async () => {
    const origins = ['https://panel.example'];
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const staff = { webauthn: { origins } } as NonNullable<typeof config.staff>;
    const panel = await createApp({ config: { ...config, staff } });
    const res = await request(panel.getHttpServer()).get('/v1/health').set('Origin', origins[0]!);
    expect(res.headers['access-control-allow-origin']).toBe(origins[0]);
    await panel.close();
  });

  test('con la base caída se dice cuándo repetir; sin sesión, los 2 MB de un mensaje ni se leen', async () => {
    const down = await request(app.getHttpServer())
      .get('/v1/test/notes/sin-base')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(503);
    expect(down.headers['retry-after']).toBe('5');
    await request(app.getHttpServer())
      .post('/v1/messaging/envelopes')
      .set('Content-Type', 'application/json')
      .send('{"text":')
      .expect(401);
  });

  test('los logs ocultan credenciales', () => {
    expect(REDACT_PATHS).toEqual(
      expect.arrayContaining(['req.headers.authorization', 'req.headers.cookie', '*.password']),
    );
  });

  test('OpenAPI se genera desde los contratos', () => {
    const doc = buildOpenApi();
    expect(Object.keys(doc.paths ?? {})).toEqual(
      expect.arrayContaining(['/v1/health', '/v1/flags/pillars']),
    );
  });
});

describe('Límite de peticiones (SEC-12)', () => {
  test('responde 429 al superar el límite', async () => {
    const app = await make({ RATE_LIMIT_PER_MINUTE: '3' });
    const server = app.getHttpServer();
    for (let i = 0; i < 3; i++) await request(server).get('/v1/flags/pillars').expect(200);
    const res = await request(server).get('/v1/flags/pillars').expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    await app.close();
  });

  test('pasado el techo por red se responde antes de leer el cuerpo, y se dice cuánto esperar (SEG-96)', async () => {
    const app = await make({ RATE_LIMIT_PER_MINUTE: '1' });
    const broken = () =>
      request(app.getHttpServer())
        .post('/v1/test/notes')
        .set('Content-Type', 'application/json')
        .send('{"text":');
    for (let i = 0; i < 50; i++) await broken().expect(400);
    const res = await broken().expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    await app.close();
  });

  test('la IP la da el proxy de delante: ni se comparte ni se inventa', async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_PER_MINUTE: '1',
    });
    const app = await createApp({ config: { ...config, trustedProxies: 1 } });
    const from = (forwarded: string) =>
      request(app.getHttpServer()).get('/v1/flags/pillars').set('X-Forwarded-For', forwarded);
    await from('203.0.113.7').expect(200);
    // Lo que añade quien llama va delante de lo que anota el proxy.
    await from('198.51.100.9, 203.0.113.7').expect(429);
    await from('203.0.113.8').expect(200);
    await app.close();
  });

  test('cada sesión tiene su propio límite aunque compartan IP', async () => {
    const app = await make({ RATE_LIMIT_PER_MINUTE: '2' });
    const server = app.getHttpServer();
    const notes = (token: string) =>
      request(server).get('/v1/test/notes').set('Authorization', `Bearer ${token}`);
    await notes(TOKEN).expect(200);
    await notes(TOKEN).expect(200);
    await notes(TOKEN).expect(429);
    // Otra sesión desde la misma IP aún puede (el token no vale: llega al guardia de sesión).
    await notes('otra-sesion-del-mismo-wifi').expect(401);
    await app.close();
  });

  test('un carácter nulo en un texto se rechaza al entrar (AUD-95)', async () => {
    const app = await make({ RATE_LIMIT_PER_MINUTE: '100' });
    const res = await request(app.getHttpServer())
      .post('/v1/test/notes')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ text: 'ab\u0000cd' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    await app.close();
  });

  test('de un error se registra el tipo y el código, nunca el mensaje con la consulta (AUD-96)', () => {
    const cause = Object.assign(new Error('invalid byte sequence'), { code: '22021' });
    const failed = new Error('Failed query: select … params: secreto', { cause });
    const logged = safeError(failed);
    expect(logged.code).toBe('22021');
    expect(JSON.stringify(logged)).not.toContain('secreto');
    expect(JSON.stringify(logged)).not.toContain('invalid byte');
  });

  test('con todos los pilares compilados, Banco responde, y solo el estado sin la edad verificada (NUC-06)', async () => {
    const app = await make({ RATE_LIMIT_PER_MINUTE: '100' });
    const get = (path: string) =>
      request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${TOKEN}`);
    await get('/v1/banco/test/estado').expect(200);
    // Este servidor de prueba no tiene identidad que dé fe de la edad: el resto se deniega.
    await get('/v1/banco/test').expect(403);
    await app.close();
  });
});
