import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { watchContract } from '../testing/contract';
import { createApp } from '../create-app';

const device = { name: 'iPhone de Marta', platform: 'ios' };
const contact = { channel: 'phone', destination: '+34612345678' };

describe('rutas de identidad', () => {
  let app: NestExpressApplication;
  let mismatches: ReadonlySet<string>;
  let env: Awaited<ReturnType<typeof setupIdentity>>;

  beforeEach(async () => {
    env = await setupIdentity();
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_PER_MINUTE: '1000',
    });
    app = await createApp({ config, identity: env.identity });
    mismatches = watchContract(app);
  });
  afterEach(async () => {
    await app.close();
    await env.close();
    expect([...mismatches]).toEqual([]);
  });

  async function signUpWithTokens() {
    const start = await request(app.getHttpServer())
      .post('/v1/auth/otp/start')
      .send({ contact, termsVersion: CURRENT_TERMS_VERSION, adultConfirmed: true })
      .expect(200);
    const verify = await request(app.getHttpServer())
      .post('/v1/auth/otp/verify')
      .send({ challengeId: start.body.challengeId, code: env.sender.lastCode(), device })
      .expect(200);
    return verify.body.tokens as { accessToken: string; refreshToken: string };
  }
  const signUp = async () => (await signUpWithTokens()).accessToken;

  test('registro, nombre de usuario y cuenta propia', async () => {
    const token = await signUp();
    const auth = { Authorization: `Bearer ${token}` };
    await request(app.getHttpServer())
      .put('/v1/account/username')
      .set(auth)
      .send({ username: 'marta.lleida', displayName: 'Marta' })
      .expect(204);
    const me = await request(app.getHttpServer()).get('/v1/account').set(auth).expect(200);
    expect(me.body).toMatchObject({ username: 'marta.lleida', displayName: 'Marta' });
  });

  test('dice por dónde se pueden recibir los códigos, sin sesión', async () => {
    const res = await request(app.getHttpServer()).get('/v1/auth/methods').expect(200);
    expect(res.body).toEqual({ channels: ['phone', 'email'] });
  });

  test('las rutas de cuenta exigen sesión', async () => {
    await request(app.getHttpServer()).get('/v1/account').expect(401);
    await request(app.getHttpServer())
      .get('/v1/account/sessions')
      .set({ Authorization: 'Bearer x'.repeat(4) })
      .expect(401);
  });

  test('rechaza campos desconocidos y códigos mal formados', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/otp/start')
      .send({ contact, admin: true })
      .expect(400);
    await request(app.getHttpServer())
      .post('/v1/auth/otp/verify')
      .send({ challengeId: 'a'.repeat(32), code: '12ab56', device })
      .expect(400);
  });

  test('un código incorrecto devuelve un error genérico', async () => {
    const start = await request(app.getHttpServer())
      .post('/v1/auth/otp/start')
      .send({ contact })
      .expect(200);
    const wrong = env.sender.lastCode() === '000000' ? '111111' : '000000';
    const res = await request(app.getHttpServer())
      .post('/v1/auth/otp/verify')
      .send({ challengeId: start.body.challengeId, code: wrong, device })
      .expect(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  test('cerrar una sesión invalida su token', async () => {
    const token = await signUp();
    const auth = { Authorization: `Bearer ${token}` };
    const sessions = await request(app.getHttpServer())
      .get('/v1/account/sessions')
      .set(auth)
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/v1/account/sessions/${sessions.body[0].id}`)
      .set(auth)
      .expect(204);
    await request(app.getHttpServer()).get('/v1/account').set(auth).expect(401);
  });

  test('verificación de identidad: la cuenta pasa a verificada (NUC-05, NUC-07)', async () => {
    const auth = { Authorization: `Bearer ${await signUp()}` };
    const start = await request(app.getHttpServer())
      .post('/v1/identity-verification')
      .set(auth)
      .expect(200);
    const done = await request(app.getHttpServer())
      .post(`/v1/identity-verification/${start.body.sessionId}/complete`)
      .set(auth)
      .expect(200);
    expect(done.body).toEqual({ verification: 'approved' });
    const me = await request(app.getHttpServer()).get('/v1/account').set(auth).expect(200);
    expect(me.body).toMatchObject({ verified: true, verification: 'approved' });
  });

  test('modos y consentimientos: valida cada modo y guarda cada cruce (NUC-10, NUC-23)', async () => {
    const auth = { Authorization: `Bearer ${await signUp()}` };
    await request(app.getHttpServer())
      .put('/v1/modes/dating')
      .set(auth)
      .send({ visibility: 'public' })
      .expect(400);
    await request(app.getHttpServer())
      .put('/v1/modes/banco')
      .set(auth)
      .send({ enabled: true })
      .expect(400);
    const dating = await request(app.getHttpServer())
      .put('/v1/modes/dating')
      .set(auth)
      .send({ enabled: true })
      .expect(200);
    expect(dating.body).toMatchObject({ mode: 'dating', enabled: true, visibility: 'verified' });
    const consents = await request(app.getHttpServer())
      .put('/v1/consents')
      .set(auth)
      .send({ decisions: [{ purpose: 'cross_contacts_dating', granted: true }] })
      .expect(200);
    expect(consents.body.consents).toContainEqual(
      expect.objectContaining({ purpose: 'cross_contacts_dating', granted: true }),
    );
  });

  test('el límite por hora de una ruta no se reinicia al renovar la sesión (SEG-37)', async () => {
    const tokens = await signUpWithTokens();
    const copy = (accessToken: string) =>
      request(app.getHttpServer())
        .post('/v1/privacy/export')
        .set({ Authorization: `Bearer ${accessToken}` })
        .send({ sections: ['account'] });
    for (let i = 0; i < 3; i++) await copy(tokens.accessToken).expect(200);
    await copy(tokens.accessToken).expect(429);
    const renewed = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(200);
    await copy(renewed.body.accessToken ?? renewed.body.tokens.accessToken).expect(429);
  });

  test('copia de datos y borrado de la cuenta (NUC-17)', async () => {
    const auth = { Authorization: `Bearer ${await signUp()}` };
    const copy = await request(app.getHttpServer())
      .post('/v1/privacy/export')
      .set(auth)
      .send({ sections: ['account', 'posts'] })
      .expect(200);
    expect(Object.keys(copy.body.sections)).toEqual(['account']);
    await request(app.getHttpServer()).delete('/v1/account').set(auth).send({}).expect(400);
    await request(app.getHttpServer())
      .delete('/v1/account')
      .set(auth)
      .send({ confirm: true })
      .expect(204);
    await request(app.getHttpServer()).get('/v1/account').set(auth).expect(401);
  });

  test('bloqueo de emergencia: solo se puede ver el estado y reactivar (NUC-25)', async () => {
    const auth = { Authorization: `Bearer ${await signUp()}` };
    const freeze = () => request(app.getHttpServer()).post('/v1/account/freeze').set(auth);
    // Sin passkey ni contraseña no habría con qué reactivar (SEG-06).
    await freeze().expect(409);
    await request(app.getHttpServer())
      .put('/v1/account/second-factor')
      .set(auth)
      .send({ password: 'castillo-gardeny-1' })
      .expect(204);
    await freeze().expect(204);
    const me = await request(app.getHttpServer()).get('/v1/account').set(auth).expect(200);
    expect(me.body.status).toBe('frozen');
    const blocked = await request(app.getHttpServer()).get('/v1/modes').set(auth).expect(423);
    expect(blocked.body.error.code).toBe('ACCOUNT_FROZEN');
    await request(app.getHttpServer()).post('/v1/identity-verification').set(auth).expect(200);
  });

  test('recuperación: misma respuesta exista o no la cuenta y sin el identificador en la URL', async () => {
    const start = await request(app.getHttpServer())
      .post('/v1/recovery')
      .send({ username: 'nadie_existe' })
      .expect(200);
    const status = await request(app.getHttpServer())
      .post('/v1/recovery/verify')
      .send({ recoveryId: start.body.recoveryId })
      .expect(200);
    expect(status.body).toEqual({ status: 'rejected', readyAt: null });
  });

  test('el buzón de desarrollo no existe fuera de desarrollo', async () => {
    await request(app.getHttpServer()).get('/v1/dev/outbox').expect(404);
  });
});
