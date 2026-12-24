import { otpChallenges, pendingLogins, sessions, webauthnChallenges } from '../schema';
import { PHONE, setupIdentity, signUp } from '../testing';

const DAY = 24 * 3600;
type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

const count = async (
  table: typeof otpChallenges | typeof pendingLogins | typeof webauthnChallenges,
) => (await env.identity.ctx.db.select().from(table)).length;

describe('qué se borra y qué no en cada limpieza (SEC-32)', () => {
  test('los códigos se guardan un día tras caducar, para que cuenten en el límite por hora', async () => {
    await env.identity.otp.start({ contact: PHONE });
    env.clock.advance(600 + DAY);
    await env.identity.retention.purgeExpired();
    expect(await count(otpChallenges)).toBe(1);
    env.clock.advance(1);
    await env.identity.retention.purgeExpired();
    expect(await count(otpChallenges)).toBe(0);
  });

  test('la limpieza no reinicia el límite de códigos por hora (SEC-12)', async () => {
    for (let i = 0; i < 5; i++) await env.identity.otp.start({ contact: PHONE });
    env.clock.advance(1800);
    await env.identity.retention.purgeExpired();
    await expect(env.identity.otp.start({ contact: PHONE })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });

  test('las entradas a medias y los retos de passkey se borran al caducar, no antes', async () => {
    const { account } = await signUp(env);
    await env.identity.secondFactor.enable(account.id, { password: 'castillo-gardeny-1' });
    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    await env.identity.access.verifyCode({
      challengeId,
      code: env.sender.lastCode(),
      device: { name: 'iPad', platform: 'ios' },
    });
    await env.identity.passkeys.loginOptions();
    env.clock.advance(299);
    await env.identity.retention.purgeExpired();
    expect([await count(pendingLogins), await count(webauthnChallenges)]).toEqual([1, 1]);
    env.clock.advance(2);
    await env.identity.retention.purgeExpired();
    expect([await count(pendingLogins), await count(webauthnChallenges)]).toEqual([0, 0]);
  });

  test('una sesión en uso no se cierra y una cerrada se guarda 90 días', async () => {
    const used = await signUp(env);
    const closed = await signUp(env);
    const me = (await env.identity.sessions.authenticate(used.tokens.accessToken))!;
    const other = (await env.identity.sessions.authenticate(closed.tokens.accessToken))!;
    await env.identity.sessions.close(me, other.sessionId);
    let { refreshToken } = used.tokens;
    for (let i = 0; i < 4; i++) {
      env.clock.advance(20 * DAY);
      ({ refreshToken } = await env.identity.sessions.refresh(refreshToken));
      await env.identity.retention.purgeExpired();
    }
    expect(await env.identity.sessions.openIds(me.accountId)).toEqual([me.sessionId]);
    const ids = async () => (await env.identity.ctx.db.select().from(sessions)).map((s) => s.id);
    expect((await ids()).sort()).toEqual([me.sessionId, other.sessionId].sort());
    env.clock.advance(10 * DAY + 1);
    await env.identity.retention.purgeExpired();
    expect(await ids()).toEqual([me.sessionId]);
  });
});
