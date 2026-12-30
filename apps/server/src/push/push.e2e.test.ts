import { NOTICE_KEY_HEADER, WebPushSubscriptionSchema } from '@lumen/contracts';
import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    await app.get(PushGate).notices!.message({
      sessionId: target!.sessionId,
      envelope: { senderId: 'laia', senderDeviceId: 1, type: 'message', body: '' },
    });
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

  test('sin el proyecto de Firebase, tampoco la de un Android (D-301)', async () => {
    const jordi = await signUpUser(app, env, 'jordivila');
    const token = `${'d'.repeat(22)}:APA91b${'x'.repeat(130)}`;
    const put = (body: object) => http().put('/v1/push-token').set(jordi.auth).send(body);
    await put({ token, via: 'google', language: 'es' }).expect(404);
    // Una dirección de Google no pasa por una de Apple.
    await put({ token, language: 'es' }).expect(400);
  });

  test('sin sesión no se consigue una llave, y sin llave no se pregunta', async () => {
    await http().post('/v1/notice-mailbox').send({ language: 'es' }).expect(401);
    await http().get('/v1/notice-mailbox').query({ after: '2026-12-29T12:00:00.000Z' }).expect(404);
  });
});

describe('avisos del navegador con la pestaña cerrada (NUC-16, D-294)', () => {
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  let app: NestExpressApplication;
  const web = mkdtempSync(join(tmpdir(), 'lumen-web-'));

  beforeAll(async () => {
    writeFileSync(join(web, 'index.html'), '');
    env = await setupIdentity();
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      IDENTITY_DATABASE_URL: 'postgres://nadie@localhost/nada',
      IDENTITY_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
      WEB_DIR: web,
      PUBLIC_URL: 'https://lumen.test',
    });
    app = await createApp({ config, identity: env.identity });
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    await env.close();
    rmSync(web, { recursive: true });
  });

  test('el navegador se apunta con la llave del servidor y sus avisos van a esa sesión', async () => {
    const http = () => request(app.getHttpServer());
    const { key } = (await http().get('/v1/push-key').expect(200)).body;
    expect(key).toMatch(/^[\w-]{87}$/);
    const marta = await signUpUser(app, env, 'martasoler');
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
    };
    const body = { subscription, language: 'ca' };
    await http().put('/v1/push-subscription').send(body).expect(401);
    await http().put('/v1/push-subscription').set(marta.auth).send(body).expect(204);
    expect(await env.identity.pushTokens.targets()).toEqual([
      expect.objectContaining({
        kind: 'web',
        token: subscription.endpoint,
        webKeys: subscription.keys,
        language: 'ca',
      }),
    ]);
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
