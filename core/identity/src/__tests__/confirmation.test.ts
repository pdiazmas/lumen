import { CONFIRMATION_TTL_SECONDS } from '../confirmation';
import { DEVICE, PHONE, setupIdentity, signUp } from '../testing';

describe('confirmar la identidad antes de una acción delicada (EST-60, SEG-03)', () => {
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  const principalOf = async (accessToken: string) =>
    (await env.identity.sessions.authenticate(accessToken))!;
  afterEach(() => env.close());
  beforeEach(async () => {
    env = await setupIdentity();
  });

  test('una sesión recién abierta vale; pasado el plazo hace falta un código de la cuenta', async () => {
    const { tokens } = await signUp(env);
    const me = await principalOf(tokens.accessToken);
    await env.identity.confirmation.assertRecent(me);

    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    const refreshed = await env.identity.sessions.refresh(tokens.refreshToken);
    const later = await principalOf(refreshed.accessToken);
    await expect(env.identity.confirmation.assertRecent(later)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
    });

    const started = await env.identity.confirmation.start(later);
    expect(started.channel).toBe('phone');
    await expect(
      env.identity.confirmation.confirm(later, started.challengeId, '000000'),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await env.identity.confirmation.confirm(later, started.challengeId, env.sender.lastCode());
    await env.identity.confirmation.assertRecent(later);

    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    await expect(env.identity.confirmation.assertRecent(later)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
    });
  });

  test('el código de otra persona no confirma mi sesión', async () => {
    const mine = await signUp(env);
    await signUp(env, undefined, '+34600111222');
    const me = await principalOf(mine.tokens.accessToken);
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    const contact = { channel: 'phone' as const, destination: '+34600111222' };
    const theirs = await env.identity.otp.start({ contact }, 'confirm');
    await expect(
      env.identity.confirmation.confirm(me, theirs.challengeId, env.sender.lastCode()),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  test('un código pedido para entrar no confirma, ni el de confirmar abre sesión', async () => {
    const { tokens } = await signUp(env);
    const me = await principalOf(tokens.accessToken);
    const expired = { code: 'CHALLENGE_EXPIRED' };
    const login = await env.identity.otp.start({ contact: PHONE });
    await expect(
      env.identity.confirmation.confirm(me, login.challengeId, env.sender.lastCode()),
    ).rejects.toMatchObject(expired);
    const { challengeId } = await env.identity.confirmation.start(me);
    await expect(
      env.identity.access.verifyCode({ challengeId, code: env.sender.lastCode(), device: DEVICE }),
    ).rejects.toMatchObject(expired);
  });
});
