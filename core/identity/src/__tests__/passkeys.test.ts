import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import { DEVICE, PHONE, setupIdentity } from '../testing';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

async function accountId() {
  const { challengeId } = await env.identity.otp.start({
    contact: PHONE,
    termsVersion: CURRENT_TERMS_VERSION,
    adultConfirmed: true,
  });
  const result = await env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device: DEVICE,
  });
  if (result.status !== 'authenticated') throw new Error('se esperaba sesión');
  return result.account.id;
}

describe('passkeys (NUC-03)', () => {
  test('las opciones de alta exigen verificación del usuario y clave residente', async () => {
    const { options } = await env.identity.passkeys.registrationOptions(await accountId());
    expect(options).toMatchObject({
      rp: { id: 'localhost', name: 'LUMEN' },
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
  });

  test('rechaza una respuesta falsa y el reto ya no vale después', async () => {
    const id = await accountId();
    const { challengeId } = await env.identity.passkeys.registrationOptions(id);
    await expect(
      env.identity.passkeys.register(id, challengeId, 'iPhone', { id: 'x' }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(
      env.identity.passkeys.register(id, challengeId, 'iPhone', { id: 'x' }),
    ).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });
  });

  test('el reto de una cuenta no sirve para otra', async () => {
    const id = await accountId();
    const { challengeId } = await env.identity.passkeys.registrationOptions(id);
    await expect(
      env.identity.passkeys.register('01900000-0000-7000-8000-000000000000', challengeId, 'x', {}),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });

  test('entrar con una passkey desconocida falla', async () => {
    const { challengeId } = await env.identity.passkeys.loginOptions();
    await expect(
      env.identity.access.signInWithPasskey(challengeId, { id: 'nada' }, DEVICE),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  });
});
