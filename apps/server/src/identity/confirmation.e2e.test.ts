import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import { CONFIRMATION_TTL_SECONDS } from '@lumen/identity';
import { setupIdentity } from '@lumen/identity/testing';
import { createTestMessaging } from '@lumen/messaging/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { identityPort, openHub } from '../messaging/bootstrap';
import { watchContract } from '../testing/contract';
import { createApp } from '../create-app';

describe('confirmar la identidad antes de una acción delicada (EST-60, SEG-03)', () => {
  let app: NestExpressApplication;
  let mismatches: ReadonlySet<string>;
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  let chat: Awaited<ReturnType<typeof createTestMessaging>>;
  const http = () => request(app.getHttpServer());

  async function start(confirm: 'true' | 'false') {
    env = await setupIdentity();
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_PER_MINUTE: '1000',
      CONFIRM_SENSITIVE_ACTIONS: confirm,
    });
    chat = await createTestMessaging(identityPort(env.identity), openHub(env.identity));
    app = await createApp({ config, identity: env.identity, messaging: chat.messaging });
    mismatches = watchContract(app);
    const started = await http()
      .post('/v1/auth/otp/start')
      .send({
        contact: { channel: 'phone', destination: '+34612345678' },
        termsVersion: CURRENT_TERMS_VERSION,
        adultConfirmed: true,
      })
      .expect(200);
    const verified = await http()
      .post('/v1/auth/otp/verify')
      .send({
        challengeId: started.body.challengeId,
        code: env.sender.lastCode(),
        device: { name: 'iPhone de Marta', platform: 'ios' },
      })
      .expect(200);
    return { Authorization: `Bearer ${verified.body.tokens.accessToken as string}` };
  }

  async function confirm(auth: { Authorization: string }) {
    const sent = await http().post('/v1/account/confirmation').set(auth).send({}).expect(200);
    await http()
      .post('/v1/account/confirmation/verify')
      .set(auth)
      .send({ challengeId: sent.body.challengeId, code: env.sender.lastCode() })
      .expect(204);
  }

  afterEach(async () => {
    await app.close();
    await chat.close();
    await env.close();
    expect([...mismatches]).toEqual([]);
  });

  test('pasado el plazo, quitar el segundo paso o borrar la cuenta piden un código', async () => {
    const auth = await start('true');
    // Recién abierta, la sesión ya cuenta como confirmada.
    await http().delete('/v1/account/second-factor').set(auth).expect(204);
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    const refused = await http().delete('/v1/account/second-factor').set(auth).expect(403);
    expect(refused.body.error.code).toBe('CONFIRMATION_REQUIRED');
    await http().delete('/v1/account').set(auth).send({ confirm: true }).expect(403);
    await http().get('/v1/account/confirmation').set(auth).expect(403);

    const sent = await http().post('/v1/account/confirmation').set(auth).send({}).expect(200);
    expect(sent.body.channel).toBe('phone');
    await http()
      .post('/v1/account/confirmation/verify')
      .set(auth)
      .send({ challengeId: sent.body.challengeId, code: '000000' })
      .expect(401);
    await http()
      .post('/v1/account/confirmation/verify')
      .set(auth)
      .send({ challengeId: sent.body.challengeId, code: env.sender.lastCode() })
      .expect(204);
    await http().get('/v1/account/confirmation').set(auth).expect(204);
    await http().delete('/v1/account/second-factor').set(auth).expect(204);
    await http().delete('/v1/account').set(auth).send({ confirm: true }).expect(204);
  });

  test('que pida el código no gasta las veces que se puede hacer cada hora (PRO9-02)', async () => {
    const auth = await start('true');
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    const download = () =>
      http()
        .post('/v1/privacy/export')
        .set(auth)
        .send({ sections: ['account'] });
    for (let i = 0; i < 4; i++) await download().expect(403);
    await confirm(auth);
    for (let i = 0; i < 3; i++) await download().expect(200);
    await download().expect(429);
  });

  test('confirmar varias cosas en una hora no deja sin código para la siguiente (REC10-01)', async () => {
    const auth = await start('true');
    for (let i = 0; i < 7; i++) await confirm(auth);
  });

  test('cancelar una recuperación y cambiar el @usuario también lo piden', async () => {
    const auth = await start('true');
    const rename = (username: string) =>
      http().put('/v1/account/username').set(auth).send({ username, displayName: 'Marta' });
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    // Ponerlo por primera vez es parte del alta; repetir el mismo no lo cambia.
    await rename('martasoler').expect(204);
    await rename('martasoler').expect(204);
    expect((await rename('otra.marta').expect(403)).body.error.code).toBe('CONFIRMATION_REQUIRED');
    const refused = await http().delete('/v1/account/recovery').set(auth).expect(403);
    expect(refused.body.error.code).toBe('CONFIRMATION_REQUIRED');
  });

  test('borrar la copia de los chats lo pide: no se recupera (MSG-28)', async () => {
    const auth = await start('true');
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    const remove = () => http().delete('/v1/messaging/backup').set(auth);
    expect((await remove().expect(403)).body.error.code).toBe('CONFIRMATION_REQUIRED');
    await confirm(auth);
    await remove().expect(204);
  });

  test('con la cuenta congelada se puede confirmar, y sin recuperación en marcha cancelarla lo dice', async () => {
    const auth = await start('true');
    await http()
      .put('/v1/account/second-factor')
      .set(auth)
      .send({ password: 'castillo-gardeny-1' })
      .expect(204);
    await http().post('/v1/account/freeze').set(auth).expect(204);
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    await confirm(auth);
    await http().delete('/v1/account/recovery').set(auth).expect(409);
  });

  test('con la opción apagada no se pide nada', async () => {
    const auth = await start('false');
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    await http().delete('/v1/account/second-factor').set(auth).expect(204);
  });
});
