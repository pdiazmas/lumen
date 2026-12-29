import { NOTICE_KEY_HEADER, WebPushSubscriptionSchema } from '@lumen/contracts';
import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { signUpUser } from '../testing/e2e';
import { PushGate } from './push-gate';
import { PushNotices } from './push-notices';

describe('avisos con la app cerrada, recogidos por el iPhone (NUC-16, D-293)', () => {
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    env = await setupIdentity();
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      IDENTITY_DATABASE_URL: 'postgres://nadie@localhost/nada',
      IDENTITY_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
    });
    app = await createApp({ config, identity: env.identity });
    await app.init();
    const gate = app.get(PushGate);
    gate.mailbox = env.identity.pushTokens;
    gate.notices = new PushNotices(env.identity, gate, async () => ({ notices: [], unread: 0 }));
  });
  afterAll(async () => {
    await app.close();
    await env.close();
  });

  test('con su llave, y sin sesión, el móvil sabe que le han escrito', async () => {
    const marta = await signUpUser(app, env, 'martasoler');
    const { key } = (
      await http().post('/v1/notice-mailbox').set(marta.auth).send({ language: 'es' }).expect(200)
    ).body;
    const [target] = await env.identity.pushTokens.targets();
    const after = env.clock.now().toISOString();
    const ask = (typed: string, status = 200) =>
      http()
        .get('/v1/notice-mailbox')
        .query({ after })
        .set(NOTICE_KEY_HEADER, typed)
        .expect(status);
    expect((await ask(key)).body).toEqual({ notice: null });
    env.clock.advance(30);
    await app.get(PushGate).notices!.message(target!.sessionId);
    expect((await ask(key)).body).toEqual({
      notice: {
        title: 'LUMEN',
        body: 'Tienes mensajes nuevos',
        href: '/mensajes',
        at: env.clock.now().toISOString(),
      },
    });
    await ask('otra', 404);
  });

  test('sin la cuenta de Apple, su dirección no se admite y la app lo sabe', async () => {
    const laia = await signUpUser(app, env, 'laiapuig');
    const address = { token: 'ab'.repeat(32), language: 'es' };
    await http().put('/v1/push-token').set(laia.auth).send(address).expect(404);
  });

  test('sin sesión no se consigue una llave, y sin llave no se pregunta', async () => {
    await http().post('/v1/notice-mailbox').send({ language: 'es' }).expect(401);
    await http().get('/v1/notice-mailbox').query({ after: '2026-12-29T12:00:00.000Z' }).expect(404);
  });
});

describe('a quién llama el servidor para avisar a un navegador', () => {
  const subscription = {
    endpoint: 'https://web.push.apple.com/abc',
    keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
  };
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
