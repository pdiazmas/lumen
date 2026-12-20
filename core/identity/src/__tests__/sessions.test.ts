import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import { ACCESS_TTL_SECONDS } from '../sessions';
import { DEVICE, PHONE, setupIdentity } from '../testing';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

async function signIn(device = DEVICE) {
  const { challengeId } = await env.identity.otp.start({
    contact: PHONE,
    termsVersion: CURRENT_TERMS_VERSION,
    adultConfirmed: true,
  });
  const result = await env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device,
  });
  if (result.status !== 'authenticated') throw new Error('se esperaba sesión');
  return result;
}

describe('sesiones (SEC-09, NUC-11, NUC-13)', () => {
  test('el token de acceso caduca a los 15 minutos', async () => {
    const { tokens } = await signIn();
    env.clock.advance(ACCESS_TTL_SECONDS + 1);
    expect(await env.identity.sessions.authenticate(tokens.accessToken)).toBeNull();
  });

  test('el refresco rota los tokens', async () => {
    const { tokens } = await signIn();
    const next = await env.identity.sessions.refresh(tokens.refreshToken);
    expect(next.refreshToken).not.toBe(tokens.refreshToken);
    expect(await env.identity.sessions.authenticate(next.accessToken)).not.toBeNull();
  });

  test('reutilizar un refresco ya usado revoca la sesión entera', async () => {
    const { tokens } = await signIn();
    const next = await env.identity.sessions.refresh(tokens.refreshToken);
    await expect(env.identity.sessions.refresh(tokens.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(await env.identity.sessions.authenticate(next.accessToken)).toBeNull();
    await expect(env.identity.sessions.refresh(next.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  test('lista los dispositivos y cierra otro', async () => {
    const phone = await signIn();
    await signIn({ name: 'MacBook Air', platform: 'desktop' });
    const principal = (await env.identity.sessions.authenticate(phone.tokens.accessToken))!;
    const list = await env.identity.sessions.list(principal);
    expect(list.map((s) => [s.deviceName, s.current])).toEqual([
      ['iPhone de Marta', true],
      ['MacBook Air', false],
    ]);
    await env.identity.sessions.close(principal, list[1]!.id);
    expect(await env.identity.sessions.list(principal)).toHaveLength(1);
  });

  test('cerrar todas las demás deja solo la actual', async () => {
    const phone = await signIn();
    const mac = await signIn({ name: 'MacBook Air', platform: 'desktop' });
    const principal = (await env.identity.sessions.authenticate(phone.tokens.accessToken))!;
    await env.identity.sessions.closeOthers(principal);
    expect(await env.identity.sessions.authenticate(mac.tokens.accessToken)).toBeNull();
    expect(await env.identity.sessions.authenticate(phone.tokens.accessToken)).not.toBeNull();
  });

  test('no se puede cerrar la sesión de otra cuenta', async () => {
    const mine = await signIn();
    const principal = (await env.identity.sessions.authenticate(mine.tokens.accessToken))!;
    await expect(
      env.identity.sessions.close(
        { ...principal, accountId: '01900000-0000-7000-8000-000000000000' },
        principal.sessionId,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
