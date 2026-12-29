import { WebPushSubscriptionSchema } from '@lumen/contracts';
import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { signUpUser } from '../testing/e2e';
import type { PushSender } from './apns';
import { PushGate } from './push-gate';
import { PushNotices } from './push-notices';

const subscription = {
  endpoint: 'https://web.push.apple.com/abc',
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
};

describe('avisos con la app cerrada, sin la cuenta de Apple (NUC-16, D-287)', () => {
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  let app: NestExpressApplication;
  let dir: string;
  const send = jest.fn<ReturnType<PushSender['send']>, Parameters<PushSender['send']>>(
    async () => 'sent',
  );
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'lumen-web-'));
    writeFileSync(join(dir, 'index.html'), '');
    env = await setupIdentity();
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      WEB_DIR: dir,
      PUBLIC_URL: 'https://lumen.test',
      IDENTITY_DATABASE_URL: 'postgres://nadie@localhost/nada',
      IDENTITY_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
    });
    app = await createApp({ config, identity: env.identity });
    await app.init();
    app.get(PushGate).notices = new PushNotices(env.identity, { send }, async () => ({
      notices: [],
      unread: 0,
    }));
  });
  afterAll(async () => {
    await app.close();
    await env.close();
    rmSync(dir, { recursive: true });
  });

  test('con el código de la app, la web del móvil recibe los avisos de esa sesión', async () => {
    const marta = await signUpUser(app, env, 'martasoler');
    const link = () => http().get('/v1/push-link').set(marta.auth).expect(200);
    expect((await link()).body).toEqual({ available: true, linked: false });
    expect((await http().get('/v1/push-key').expect(200)).body.key).toMatch(/^[\w-]{87}$/);

    const { code } = (await http().post('/v1/push-link').set(marta.auth).expect(200)).body;
    const claim = (typed: string, status: number) =>
      http()
        .post('/v1/push-link/claim')
        .send({ code: typed, subscription, language: 'es' })
        .expect(status);
    await claim('22222222', 404);
    await claim(code, 204);
    expect(send.mock.calls[0]).toMatchObject([
      { token: subscription.endpoint, webKeys: subscription.keys },
      { body: 'Listo: los avisos llegarán aquí' },
    ]);
    // Un código sirve una vez.
    await claim(code, 404);
    expect((await link()).body).toEqual({ available: true, linked: true });

    await http().delete('/v1/push-link').set(marta.auth).expect(204);
    expect((await link()).body).toEqual({ available: true, linked: false });
  });

  test('sin sesión no se consigue un código', async () => {
    await http().get('/v1/push-link').expect(401);
    await http().post('/v1/push-link').expect(401);
  });

  test.each([
    'http://web.push.apple.com/abc',
    'https://web.push.apple.com.malo.test/abc',
    'https://malopush.apple.com/abc',
    'https://web.push.apple.com:8443/abc',
    'https://127.0.0.1/abc',
    'https://fcm.googleapis.com@malo.test/abc',
  ])('el servidor no llama a %s', (endpoint) => {
    expect(WebPushSubscriptionSchema.safeParse({ ...subscription, endpoint }).success).toBe(false);
  });
  test.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://db5p.notify.windows.com/w/?token=abc',
  ])('sí a %s', (endpoint) => {
    expect(WebPushSubscriptionSchema.safeParse({ ...subscription, endpoint }).success).toBe(true);
  });
});
