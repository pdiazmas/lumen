import { Controller, Get, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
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
      LUMEN_PILLARS: 'social,citas',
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
      pillars: ['social', 'citas'],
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
    const res = await request(app.getHttpServer())
      .get('/v1/test/notes/boom')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(500);
    expect(res.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toContain('SELECT');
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
    expect(res.body).toEqual({ pillars: ['social', 'citas'] });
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
