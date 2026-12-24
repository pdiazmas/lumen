import { CONFIRMATION_TTL_SECONDS } from '../confirmation';
import { setupIdentity, signUp } from '../testing';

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
    const { challengeId } = await env.identity.otp.start({
      contact: { channel: 'phone', destination: '+34600111222' },
    });
    await expect(
      env.identity.confirmation.confirm(me, challengeId, env.sender.lastCode()),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });
});
