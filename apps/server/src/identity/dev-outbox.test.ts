import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { DevOutbox } from './dev-outbox';

const KEY = 'clave-de-prueba-del-buzon-1234';
/** Alojado en internet, el servidor no arranca sin las cuentas. */
const HOSTED = {
  NODE_ENV: 'preview',
  DEV_OUTBOX_KEY: KEY,
  IDENTITY_DATABASE_URL: 'postgres://lumen@localhost:5432/lumen_identity',
  IDENTITY_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
};

async function start(env: Record<string, string>) {
  const devOutbox = new DevOutbox();
  await devOutbox.send({ address: '+34600000001' }, 'otp', { code: '123456' });
  return createApp({ config: loadConfig({ LOG_LEVEL: 'silent', ...env }), devOutbox });
}

describe('buzón de códigos de la versión de prueba', () => {
  let app: NestExpressApplication;
  afterEach(() => app.close());
  const read = () => request(app.getHttpServer()).get('/v1/dev/outbox');

  test('alojado en internet exige la clave y no enseña nada sin ella', async () => {
    app = await start(HOSTED);
    const denied = await read().expect(401);
    expect(denied.headers['www-authenticate']).toContain('Basic');
    expect(denied.text).not.toContain('123456');
    await read().auth('lumen', 'otra-clave').expect(401);
    const allowed = await read().auth('lumen', KEY).expect(200);
    expect(allowed.body.items[0].vars.code).toBe('123456');
  });

  test('probar claves sin parar se frena', async () => {
    app = await start(HOSTED);
    for (let i = 0; i < 10; i++) await read().expect(401);
    await read().auth('lumen', KEY).expect(429);
  });

  test('en el ordenador de desarrollo se lee sin clave', async () => {
    app = await start({ NODE_ENV: 'development' });
    await read().expect(200);
  });
});
