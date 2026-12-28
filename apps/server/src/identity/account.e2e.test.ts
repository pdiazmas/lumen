import { AUTH_THROTTLE } from './auth.controller';
import {
  APP_CONTRACT_HEADER,
  NOTIFICATION_DEFAULTS,
  RECOVERY_WAIT_SECONDS,
} from '@lumen/contracts';
import type { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { closeIdentityApp, identityApp, signUpUser, verifyIdentity } from '../testing/e2e';

const device = { name: 'iPad de Marta', platform: 'ios' };
const PASSWORD = 'castillo-gardeny-1';

describe('rutas de la cuenta: entrar, recuperar y protegerla', () => {
  let app: NestExpressApplication;
  let mismatches: ReadonlySet<string>;
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  const http = () => request(app.getHttpServer());
  const user = (username: string) => signUpUser(app, env, username);

  beforeEach(async () => {
    ({ app, env, mismatches } = await identityApp());
  });
  afterEach(() => closeIdentityApp({ app, env, mismatches }));

  const enter = async (phone: string) => {
    const started = await http()
      .post('/v1/auth/otp/start')
      .send({ contact: { channel: 'phone', destination: phone } })
      .expect(200);
    return http()
      .post('/v1/auth/otp/verify')
      .send({ challengeId: started.body.challengeId, code: env.sender.lastCode(), device })
      .expect(200);
  };

  test('entrar con dos pasos: el código no da sesión, la contraseña sí (NUC-04)', async () => {
    const marta = await user('martasoler');
    await http()
      .put('/v1/account/second-factor')
      .set(marta.auth)
      .send({ password: PASSWORD, hint: 'el castillo' })
      .expect(204);
    const step = await enter(marta.phone);
    expect(step.body).toEqual({
      status: 'second_factor_required',
      pendingId: expect.any(String),
      hint: 'el castillo',
      username: 'martasoler',
    });
    const { pendingId } = step.body;
    const wrong = await http()
      .post('/v1/auth/second-factor')
      .send({ pendingId, password: 'otra-cosa-12' })
      .expect(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    const done = await http()
      .post('/v1/auth/second-factor')
      .send({ pendingId, password: PASSWORD })
      .expect(200);
    const me = await http()
      .get('/v1/account')
      .set({ Authorization: `Bearer ${done.body.tokens.accessToken}` })
      .expect(200);
    expect(me.body).toMatchObject({ id: marta.accountId, secondFactor: true });
    // Ninguna respuesta enseña el resumen de la contraseña.
    expect(JSON.stringify(me.body)).not.toMatch(/argon|hash/i);
  });

  test('congelar y reactivar con selfie y contraseña (NUC-25)', async () => {
    const marta = await user('martasoler');
    await http()
      .put('/v1/account/second-factor')
      .set(marta.auth)
      .send({ password: PASSWORD })
      .expect(204);
    await http().post('/v1/account/freeze').set(marta.auth).expect(204);
    for (const path of ['/v1/blocks', '/v1/consents', '/v1/account/passkeys'])
      expect((await http().get(path).set(marta.auth)).status).toBe(423);
    // Lo que se sigue cobrando se puede ver y cancelar.
    await http().get('/v1/plus').set(marta.auth).expect(200);
    await http().post('/v1/plus/cancel').set(marta.auth).expect(200);
    env.clock.advance(1);
    const { body } = await http().post('/v1/identity-verification').set(marta.auth).expect(200);
    const unfreeze = (password: string) =>
      http()
        .post('/v1/account/unfreeze')
        .set(marta.auth)
        .send({ verificationSessionId: body.sessionId, proof: { kind: 'password', password } });
    // Sin el selfie terminado, ni con la contraseña buena.
    await unfreeze(PASSWORD).expect(403);
    await http()
      .post(`/v1/identity-verification/${body.sessionId}/complete`)
      .set(marta.auth)
      .expect(200);
    await unfreeze('otra-cosa-12').expect(401);
    await unfreeze(PASSWORD).expect(204);
    const me = await http().get('/v1/account').set(marta.auth).expect(200);
    expect(me.body).toMatchObject({ status: 'active', frozenAt: null });
    await http().get('/v1/blocks').set(marta.auth).expect(200);
  });

  test('recuperar la cuenta de principio a fin, y el dueño la ve y la cancela (NUC-14)', async () => {
    const marta = await user('martasoler');
    await verifyIdentity(app, marta.auth);
    const start = async () => {
      const { body } = await http()
        .post('/v1/recovery')
        .send({ username: 'martasoler' })
        .expect(200);
      const { recoveryId } = body as { recoveryId: string };
      const waiting = await http().post('/v1/recovery/verify').send({ recoveryId }).expect(200);
      expect(waiting.body.status).toBe('waiting');
      return recoveryId;
    };
    const cancelled = await start();
    expect(env.sender.sent.at(-1)).toMatchObject({
      address: marta.phone,
      template: 'recovery_started',
    });
    const pending = () => http().get('/v1/account/recovery').set(marta.auth).expect(200);
    expect((await pending()).body).toMatchObject({ pending: true });
    await http().delete('/v1/account/recovery').set(marta.auth).expect(204);
    expect((await pending()).body).toEqual({ pending: false, readyAt: null, canCancel: true });

    const recoveryId = await start();
    const finish = (id: string) =>
      http().post('/v1/recovery/finish').send({ recoveryId: id, device });
    await finish(recoveryId).expect(403);
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    await finish(cancelled).expect(403);
    const status = await http().post('/v1/recovery/status').send({ recoveryId }).expect(200);
    expect(status.body.status).toBe('ready');
    const done = await finish(recoveryId).expect(200);
    expect(done.body).toMatchObject({
      status: 'authenticated',
      account: { username: 'martasoler' },
    });
    const sessions = await http()
      .get('/v1/account/sessions')
      .set({ Authorization: `Bearer ${done.body.tokens.accessToken}` })
      .expect(200);
    expect(sessions.body).toEqual([expect.objectContaining({ deviceName: device.name })]);
  });

  test('cerrar las demás sesiones deja abierta la propia y no se puede cerrar la de otra persona (NUC-13)', async () => {
    const marta = await user('martasoler');
    const adrian = await user('adrianr');
    const other = (await enter(marta.phone)).body.tokens as {
      accessToken: string;
      refreshToken: string;
    };
    const [foreign] = (await http().get('/v1/account/sessions').set(adrian.auth)).body;
    await http().delete(`/v1/account/sessions/${foreign.id}`).set(marta.auth).expect(404);
    await http().delete('/v1/account/sessions').set(marta.auth).expect(204);
    await http().get('/v1/account').set(marta.auth).expect(200);
    await http().get('/v1/account').set(adrian.auth).expect(200);
    await http()
      .get('/v1/account')
      .set({ Authorization: `Bearer ${other.accessToken}` })
      .expect(401);
    await http().post('/v1/auth/refresh').send({ refreshToken: other.refreshToken }).expect(401);
  });

  test('passkeys: lista propia, retos distintos y una firma inventada no entra (NUC-03)', async () => {
    const marta = await user('martasoler');
    const list = await http().get('/v1/account/passkeys').set(marta.auth).expect(200);
    expect(list.body).toEqual([]);
    const adding = await http().post('/v1/account/passkeys/options').set(marta.auth).expect(200);
    expect(adding.body.options).toMatchObject({
      rp: { id: 'localhost' },
      authenticatorSelection: { userVerification: 'required' },
    });
    const first = await http().post('/v1/auth/passkey/options').expect(200);
    const second = await http().post('/v1/auth/passkey/options').expect(200);
    expect(second.body.options.challenge).not.toBe(first.body.options.challenge);
    // Sin decir si alguna cuenta tiene passkeys: la lista de llaves no se envía.
    expect(first.body.options.allowCredentials ?? []).toEqual([]);
    const forged = await http()
      .post('/v1/auth/passkey/verify')
      .send({ challengeId: first.body.challengeId, response: { id: 'x'.repeat(22) }, device })
      .expect(401);
    expect(forged.body.error.code).toBe('INVALID_CREDENTIALS');
    await http()
      .delete(`/v1/account/passkeys/${'x'.repeat(22)}`)
      .set(marta.auth)
      .expect(404);
    await http().delete('/v1/account/passkeys/corto').set(marta.auth).expect(400);
  });

  test('bloquear, avisos e historial de consentimientos: cada cuenta los suyos', async () => {
    const marta = await user('martasoler');
    const adrian = await user('adrianr');
    const profile = (who: typeof marta, of: typeof marta) =>
      http().get(`/v1/profiles/${of.accountId}`).set(who.auth);
    /** Varios de una vez: quien no se puede ver falta, sin decir por qué. */
    const seen = async (who: typeof marta, ids: string[]) =>
      (await http().post('/v1/profiles').set(who.auth).send({ ids }).expect(200)).body.profiles.map(
        (p: { accountId: string }) => p.accountId,
      );
    const both = [marta.accountId, adrian.accountId];
    expect((await seen(adrian, [...both, '01900000-0000-7000-8000-00000000000f'])).sort()).toEqual(
      [...both].sort(),
    );
    await http().post('/v1/profiles').set(adrian.auth).send({ ids: [] }).expect(400);
    await http().post('/v1/profiles').send({ ids: both }).expect(401);
    const { body } = await profile(adrian, marta).expect(200);
    // Lo que ve cualquiera: ni teléfono ni estado de la cuenta.
    expect(Object.keys(body).sort()).toEqual(['accountId', 'displayName', 'username', 'verified']);
    await http()
      .post('/v1/blocks')
      .set(marta.auth)
      .send({ accountId: marta.accountId })
      .expect(400);
    await http()
      .post('/v1/blocks')
      .set(marta.auth)
      .send({ accountId: adrian.accountId })
      .expect(204);
    await profile(adrian, marta).expect(404);
    await profile(marta, adrian).expect(404);
    expect(await seen(adrian, both)).toEqual([adrian.accountId]);
    expect(await seen(marta, both)).toEqual([marta.accountId]);
    // Quien está bloqueado no se entera ni puede quitárselo.
    expect((await http().get('/v1/blocks').set(adrian.auth)).body).toEqual({ blocked: [] });
    await http().delete(`/v1/blocks/${marta.accountId}`).set(adrian.auth).expect(204);
    await profile(adrian, marta).expect(404);
    await http().delete(`/v1/blocks/${adrian.accountId}`).set(marta.auth).expect(204);
    await profile(adrian, marta).expect(200);

    const prefs = { ...NOTIFICATION_DEFAULTS, quietHours: !NOTIFICATION_DEFAULTS.quietHours };
    await http().put('/v1/notification-preferences').set(marta.auth).send(prefs).expect(200);
    const read = (who: typeof marta) =>
      http()
        .get('/v1/notification-preferences')
        .set({ ...who.auth, [APP_CONTRACT_HEADER]: '1' })
        .expect(200);
    expect((await read(marta)).body).toEqual(prefs);
    expect((await read(adrian)).body).toEqual(NOTIFICATION_DEFAULTS);
    // La primera app no conoce el interruptor de la Tienda: ni lo recibe ni lo manda.
    const { tienda: _shop, ...topics } = prefs.topics;
    const first = await http()
      .put('/v1/notification-preferences')
      .set(marta.auth)
      .send({ ...prefs, topics })
      .expect(200);
    expect(first.body.topics).toEqual(topics);
    expect((await read(marta)).body).toEqual(prefs);

    const history = await http().get('/v1/consents/history').set(marta.auth).expect(200);
    expect(history.body.history).toEqual([
      expect.objectContaining({ purpose: 'terms', granted: true }),
    ]);
  });

  test('disponibilidad del nombre de usuario: el de otra persona y los reservados, no (NUC-02)', async () => {
    const marta = await user('martasoler');
    const available = async (name: string) =>
      (await http().get(`/v1/account/username-availability/${name}`).set(marta.auth).expect(200))
        .body.available as boolean;
    expect(await available('adrianr')).toBe(true);
    const adrian = await user('adrianr');
    expect(await available('adrianr')).toBe(false);
    expect(await available('soporte')).toBe(false);
    const taken = await http()
      .put('/v1/account/username')
      .set(adrian.auth)
      .send({ username: 'martasoler', displayName: 'Adrián' })
      .expect(409);
    expect(taken.body.error.code).toBe('USERNAME_TAKEN');
  });

  test('las rutas de acceso cortan a la misma IP y dicen cuánto esperar (SEC-12)', async () => {
    const attempt = (i: number) =>
      http()
        .post('/v1/auth/second-factor')
        // Un token inventado distinto cada vez no abre un contador nuevo.
        .set({ Authorization: `Bearer inventado-${i}-0123456789` })
        .send({ pendingId: 'x'.repeat(32), password: PASSWORD });
    const { limit } = AUTH_THROTTLE.default;
    for (let i = 0; i < limit; i++) expect((await attempt(i)).status).toBe(410);
    const refused = await attempt(limit);
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('RATE_LIMITED');
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
  });

  test('quien ha cambiado los contactos no para la recuperación borrando la cuenta', async () => {
    const marta = await user('martasoler');
    await verifyIdentity(app, marta.auth);
    env.clock.advance(90 * 24 * 3600);
    const { tokens } = (await enter(marta.phone)).body;
    const auth = { Authorization: `Bearer ${tokens.accessToken}` };
    const contact = { channel: 'phone', destination: '+34600000099' };
    const started = await http()
      .post('/v1/account/contacts')
      .set(auth)
      .send({ contact })
      .expect(200);
    await http()
      .post('/v1/account/contacts/verify')
      .set(auth)
      .send({ challengeId: started.body.challengeId, code: env.sender.lastCode() })
      .expect(204);
    const { recoveryId } = (
      await http().post('/v1/recovery').send({ username: 'martasoler' }).expect(200)
    ).body;
    await http().post('/v1/recovery/verify').send({ recoveryId }).expect(200);
    const pending = await http().get('/v1/account/recovery').set(auth).expect(200);
    expect(pending.body).toMatchObject({ pending: true, canCancel: false });
    await http().delete('/v1/account/recovery').set(auth).expect(403);
    await http().delete('/v1/account').set(auth).send({ confirm: true }).expect(403);
  });
});
