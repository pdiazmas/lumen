import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { watchContract } from '../testing/contract';
import { signUpUser } from '../testing/e2e';

const PASSWORD = 'una frase larga y rara';

describe('el móvil como autenticador (D-290)', () => {
  let app: NestExpressApplication;
  let mismatches: ReadonlySet<string>;
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  let phone: Awaited<ReturnType<typeof signUpUser>>;
  const post = (path: string, body: object, auth: Record<string, string> = {}) =>
    request(app.getHttpServer()).post(path).set(auth).send(body);

  beforeAll(async () => {
    env = await setupIdentity();
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      CONFIRM_SENSITIVE_ACTIONS: 'true',
    });
    app = await createApp({ config, identity: env.identity });
    mismatches = watchContract(app);
    phone = await signUpUser(app, env, 'martasoler');
  });
  afterAll(async () => {
    await app.close();
    await env.close();
    expect([...mismatches]).toEqual([]);
  });

  /** Entra en el navegador con el código que llega al teléfono de la cuenta. */
  const enter = async () => {
    const contact = { channel: 'phone', destination: phone.phone };
    const { body } = await post('/v1/auth/otp/start', { contact }).expect(200);
    const code = env.sender.lastCode();
    const device = { name: 'Navegador', platform: 'web' };
    const { challengeId } = body;
    return (await post('/v1/auth/otp/verify', { challengeId, code, device }).expect(200)).body;
  };
  const pending = async () =>
    (await request(app.getHttpServer()).get('/v1/account/approvals').set(phone.auth).expect(200))
      .body;

  test('entra en el navegador con el código que lee el móvil; lo delicado pide otro', async () => {
    const asked = (await post('/v1/auth/link', { deviceName: 'Navegador' }).expect(200)).body;
    const claim = () => post('/v1/auth/approval', { requestId: asked.requestId });
    expect((await claim().expect(200)).body).toEqual({ status: 'waiting' });

    const { code } = asked;
    await post('/v1/account/approvals/link/find', { code }).expect(401);
    const found = await post('/v1/account/approvals/link/find', { code }, phone.auth).expect(200);
    expect(found.body).toMatchObject({ kind: 'login', deviceName: 'Navegador' });
    await post('/v1/account/approvals/link', { code, chats: 'cifrado' }, phone.auth).expect(204);

    const { status, result, chats } = (await claim().expect(200)).body;
    expect({ status, chats, id: result.account.id }).toEqual({
      status: 'approved',
      chats: 'cifrado',
      id: phone.accountId,
    });
    await claim().expect(410);
    const browser = { Authorization: `Bearer ${result.tokens.accessToken}` };
    await request(app.getHttpServer()).delete('/v1/account/second-factor').set(browser).expect(403);
    await post('/v1/account/confirmation/approval', {}, browser).expect(409);
    await post('/v1/account/approvals/link', { code }, browser).expect(403);
  });

  test('sustituye a la contraseña de dos pasos y al código que confirma', async () => {
    await request(app.getHttpServer())
      .put('/v1/account/second-factor')
      .set(phone.auth)
      .send({ password: PASSWORD })
      .expect(204);
    const { pendingId } = await enter();
    const asked = (await post('/v1/auth/second-factor/approval', { pendingId }).expect(200)).body;
    const [seen] = await pending();
    expect(seen.kind).toBe('second_factor');
    await post(`/v1/account/approvals/${seen.id}`, { number: asked.number }, phone.auth).expect(
      204,
    );
    const { requestId } = asked;
    const { result } = (await post('/v1/auth/approval', { requestId }).expect(200)).body;
    const browser = { Authorization: `Bearer ${result.tokens.accessToken}` };

    const confirm = (await post('/v1/account/confirmation/approval', {}, browser).expect(200)).body;
    const [change] = await pending();
    expect(change.kind).toBe('confirm');
    await request(app.getHttpServer())
      .delete(`/v1/account/approvals/${change.id}`)
      .set(phone.auth)
      .expect(204);
    const answer = await post('/v1/auth/approval', { requestId: confirm.requestId }).expect(200);
    expect(answer.body).toEqual({ status: 'denied' });
    expect(await pending()).toEqual([]);
  });
});
