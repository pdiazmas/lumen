import { CURRENT_TERMS_VERSION, type ChatContent } from '@lumen/contracts';
import { decryptStream, encryptStream, generateKey, initCrypto, uuidv7 } from '@lumen/crypto';
import { NodeSignalEngine } from '@lumen/crypto/signal';
import { setupIdentity } from '@lumen/identity/testing';
import { MemoryDeviceStore, MessagingClient, type MessagingApi } from '@lumen/messaging/client';
import { createTestMessaging } from '@lumen/messaging/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { WebSocket } from 'ws';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { SessionVerifier } from '../identity/verifier';
import { identityPort } from './bootstrap';
import { DeliveryHub, STREAM_PATH } from './delivery-hub';

const device = { name: 'iPhone', platform: 'ios' };
const header = () => ({
  v: 1 as const,
  id: uuidv7(),
  sentAt: new Date().toISOString(),
  mode: 'social' as const,
});
const text = (value: string): ChatContent => ({ ...header(), kind: 'text', text: value });

describe('rutas de mensajería (MSG-01, MSG-28, SEC-18)', () => {
  let app: NestExpressApplication;
  let identityEnv: Awaited<ReturnType<typeof setupIdentity>>;
  let messagingEnv: Awaited<ReturnType<typeof createTestMessaging>>;
  let hub: DeliveryHub;
  let phoneNumber = 0;

  beforeAll(() => initCrypto());
  beforeEach(async () => {
    identityEnv = await setupIdentity();
    hub = new DeliveryHub();
    messagingEnv = await createTestMessaging(identityPort(identityEnv.identity), hub);
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_PER_MINUTE: '1000',
    });
    app = await createApp({
      config,
      identity: identityEnv.identity,
      messaging: messagingEnv.messaging,
    });
    await app.listen(0, '127.0.0.1');
    hub.attach(
      app.getHttpServer(),
      new SessionVerifier(identityEnv.identity),
      messagingEnv.messaging,
      [],
    );
  });
  afterEach(async () => {
    hub.close();
    await app.close();
    await messagingEnv.close();
    await identityEnv.close();
  });

  const http = () => request(app.getHttpServer());
  const downloadBytes = async (path: string, auth: Record<string, string>): Promise<Buffer> => {
    const res = await http()
      .get(path)
      .set(auth)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    return res.body as Buffer;
  };

  async function signUp(username: string) {
    const start = await http()
      .post('/v1/auth/otp/start')
      .send({
        contact: {
          channel: 'phone',
          destination: `+3461200${String(++phoneNumber).padStart(4, '0')}`,
        },
        termsVersion: CURRENT_TERMS_VERSION,
        adultConfirmed: true,
      })
      .expect(200);
    const verify = await http()
      .post('/v1/auth/otp/verify')
      .send({ challengeId: start.body.challengeId, code: identityEnv.sender.lastCode(), device })
      .expect(200);
    const token = verify.body.tokens.accessToken as string;
    const auth = { Authorization: `Bearer ${token}` };
    await http()
      .put('/v1/account/username')
      .set(auth)
      .send({ username, displayName: username })
      .expect(204);
    return { accountId: verify.body.account.id as string, token, auth };
  }

  /** El cliente real de la app con libsignal de Node, hablando HTTP con el servidor. */
  async function phone(username: string) {
    const user = await signUp(username);
    const call = async (method: 'get' | 'put' | 'post', path: string, body?: object) => {
      const res = await http()[method](`/v1/messaging${path}`).set(user.auth).send(body);
      if (res.status >= 400) throw Object.assign(new Error(res.body.error.code), res.body.error);
      return res.body;
    };
    const api: MessagingApi = {
      register: (req) => call('put', '/device', req),
      uploadPreKeys: (req) => call('post', '/prekeys', req),
      preKeyCount: () => call('get', '/prekeys'),
      bundles: (id) => call('get', `/keys/${id}`),
      send: (req) => call('post', '/messages', req),
      inbox: () => call('get', '/messages'),
      ack: (ids) => call('post', '/messages/ack', { ids }),
    };
    const client = new MessagingClient(
      user.accountId,
      await NodeSignalEngine.create(),
      api,
      new MemoryDeviceStore(),
    );
    await client.start();
    return { ...user, client };
  }

  test('dos móviles se escriben por la API y el servidor no ve el texto', async () => {
    const marta = await phone('marta');
    const jordi = await phone('jordi');
    const found = await http().get('/v1/directory?q=@jor').set(marta.auth).expect(200);
    expect(found.body.profiles).toMatchObject([{ accountId: jordi.accountId, username: 'jordi' }]);

    await marta.client.send(jordi.accountId, text('¿Cenamos el viernes?'));
    const raw = await http().get('/v1/messaging/messages').set(jordi.auth).expect(200);
    expect(JSON.stringify(raw.body)).not.toContain('Cenamos');
    const got = await jordi.client.fetch();
    expect(got.messages.map((m) => m.content)).toMatchObject([{ text: '¿Cenamos el viernes?' }]);

    await jordi.client.send(marta.accountId, text('Sí, a las 21:00'));
    expect((await marta.client.fetch()).messages[0]!.content).toMatchObject({
      text: 'Sí, a las 21:00',
    });
    expect((await marta.client.safetyNumber(jordi.accountId))?.displayable).toBe(
      (await jordi.client.safetyNumber(marta.accountId))?.displayable,
    );
  });

  test('el canal en tiempo real avisa tras autenticarse en el primer mensaje', async () => {
    const marta = await phone('marta');
    const jordi = await phone('jordi');
    const { port } = app.getHttpServer().address() as AddressInfo;
    const socket = new WebSocket(`ws://127.0.0.1:${port}${STREAM_PATH}`);
    const messages: string[] = [];
    await new Promise<void>((resolve) => socket.on('open', () => resolve()));
    socket.on('message', (data) => messages.push(JSON.parse(String(data)).type));
    socket.send(JSON.stringify({ type: 'auth', accessToken: jordi.token }));
    await waitFor(() => messages.includes('ready'));
    await marta.client.send(jordi.accountId, text('hola'));
    await waitFor(() => messages.includes('envelopes'));
    socket.close();

    const intruder = new WebSocket(`ws://127.0.0.1:${port}${STREAM_PATH}`);
    const code = await new Promise<number>((resolve) => {
      intruder.on('open', () =>
        intruder.send(JSON.stringify({ type: 'auth', accessToken: 'x'.repeat(40) })),
      );
      intruder.on('close', (c) => resolve(c));
    });
    expect(code).toBe(4401);
  });

  test('sin bloqueo no hay paquetes; con bloqueo, 404 igual que si no existiera', async () => {
    const marta = await phone('marta');
    const jordi = await phone('jordi');
    await http()
      .post('/v1/blocks')
      .set(jordi.auth)
      .send({ accountId: marta.accountId })
      .expect(204);
    await http().get(`/v1/messaging/keys/${jordi.accountId}`).set(marta.auth).expect(404);
    await http().get(`/v1/messaging/keys/${uuidv7()}`).set(marta.auth).expect(404);
    await http().get('/v1/directory?q=jordi').set(marta.auth).expect(200, { profiles: [] });
  });

  test('las rutas exigen sesión y validan la entrada', async () => {
    await http().get('/v1/messaging/messages').expect(401);
    const marta = await signUp('marta');
    await http().get('/v1/messaging/messages').set(marta.auth).expect(404);
    await http()
      .post('/v1/messaging/messages')
      .set(marta.auth)
      .send({ recipientId: uuidv7(), envelopes: [], extra: 1 })
      .expect(400);
  });

  test('la copia cifrada se sube, se baja y se borra con la cuenta', async () => {
    const marta = await phone('marta');
    const bytes = Buffer.from([1, 2, 3, 250, 251]);
    await http()
      .put('/v1/messaging/backup')
      .set({ ...marta.auth, 'Content-Type': 'application/octet-stream' })
      .send(bytes)
      .expect(204);
    const info = await http().get('/v1/messaging/backup/info').set(marta.auth).expect(200);
    expect(info.body.backup.size).toBe(5);
    expect(Buffer.compare(await downloadBytes('/v1/messaging/backup', marta.auth), bytes)).toBe(0);

    await http().delete('/v1/account').set(marta.auth).send({ confirm: true }).expect(204);
    expect(messagingEnv.blobs.objects.size).toBe(0);
  });

  test('un adjunto viaja cifrado: el servidor solo ve bytes opacos (MSG-09)', async () => {
    const marta = await phone('marta');
    const jordi = await phone('jordi');
    const key = generateKey();
    const photo = Buffer.from('foto-de-prueba'.repeat(10_000));
    const sealed = Buffer.from(await encryptStream(key, photo));
    const up = await http()
      .put('/v1/messaging/attachments')
      .set({ ...marta.auth, 'Content-Type': 'application/octet-stream' })
      .send(sealed)
      .expect(200);
    expect(sealed.includes(Buffer.from('foto-de-prueba'))).toBe(false);

    await marta.client.send(jordi.accountId, {
      ...header(),
      kind: 'attachment',
      attachment: {
        id: up.body.id,
        key: Buffer.from(key).toString('base64'),
        type: 'image',
        mime: 'image/jpeg',
        size: photo.length,
      },
    });
    const [got] = (await jordi.client.fetch()).messages;
    if (got?.content.kind !== 'attachment') throw new Error('se esperaba un adjunto');
    const down = await downloadBytes(
      `/v1/messaging/attachments/${got.content.attachment.id}`,
      jordi.auth,
    );
    const plain = await decryptStream(Buffer.from(got.content.attachment.key, 'base64'), down);
    expect(Buffer.compare(Buffer.from(plain), photo)).toBe(0);
  });

  test('una sala de llamada da pase a quien tiene el id, salvo bloqueo (MSG-17)', async () => {
    const marta = await signUp('marta');
    const jordi = await signUp('jordi');
    const { body } = await http().post('/v1/messaging/calls').set(marta.auth).expect(201);
    const pass = await http()
      .post(`/v1/messaging/calls/${body.id}/join`)
      .set(jordi.auth)
      .expect(200);
    expect(pass.body).toEqual({
      url: 'wss://llamadas.test',
      token: `${body.id}:${jordi.accountId}`,
    });
    await http().post(`/v1/messaging/calls/${uuidv7()}/join`).set(jordi.auth).expect(404);
    await http()
      .post('/v1/blocks')
      .set(marta.auth)
      .send({ accountId: jordi.accountId })
      .expect(204);
    await http().post(`/v1/messaging/calls/${body.id}/join`).set(jordi.auth).expect(404);
  });

  test('una denuncia guarda solo lo que el denunciante decide compartir (MSG-40)', async () => {
    const marta = await signUp('marta');
    const jordi = await signUp('jordi');
    const report = {
      accountId: jordi.accountId,
      reason: 'harassment',
      messages: [{ sentAt: '2026-12-20T10:00:00.000Z', text: 'mensaje sintético' }],
    };
    const res = await http().post('/v1/messaging/reports').set(marta.auth).send(report).expect(201);
    const [saved] = await messagingEnv.messaging.reports.against(jordi.accountId);
    expect(saved).toMatchObject({
      id: res.body.id,
      reporterId: marta.accountId,
      reason: 'harassment',
    });
    await http()
      .post('/v1/messaging/reports')
      .set(marta.auth)
      .send({ ...report, accountId: marta.accountId })
      .expect(400);
  });
});

async function waitFor(check: () => boolean, timeoutMs = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
}
