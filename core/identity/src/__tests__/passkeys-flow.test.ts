import { DEVICE, PHONE, setupIdentity, signUp } from '../testing';
import { VirtualAuthenticator } from './virtual-authenticator';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

/** Cuenta con una passkey dada de alta de verdad. */
async function withPasskey(phone: string = PHONE.destination) {
  const session = await signUp(env, DEVICE, phone);
  const key = new VirtualAuthenticator();
  const { passkeys } = env.identity;
  const { challengeId, options } = await passkeys.registrationOptions(session.account.id);
  await passkeys.register(session.account.id, challengeId, 'iPhone', key.create(options));
  return { ...session, key };
}
const enter = async (
  key: VirtualAuthenticator,
  signing?: Parameters<VirtualAuthenticator['get']>[1],
) => {
  const { challengeId, options } = await env.identity.passkeys.loginOptions();
  return env.identity.access.signInWithPasskey(challengeId, key.get(options, signing), DEVICE);
};

describe('passkeys con una llave que firma de verdad (NUC-03)', () => {
  test('dar de alta una passkey y entrar con ella, sin pedir la contraseña de dos pasos', async () => {
    const { account, key } = await withPasskey();
    await env.identity.secondFactor.enable(account.id, { password: 'castillo-gardeny-1' });
    const result = await enter(key);
    expect(result).toMatchObject({
      status: 'authenticated',
      created: false,
      account: { id: account.id, passkeys: 1 },
    });
    const [saved] = await env.identity.passkeys.list(account.id);
    expect(saved).toMatchObject({ id: key.credentialId, name: 'iPhone' });
    expect(saved!.lastUsedAt).toBe(env.clock.now().toISOString());
    // Las que ya tiene no se ofrecen otra vez en el mismo aparato.
    const { options } = await env.identity.passkeys.registrationOptions(account.id);
    expect(options.excludeCredentials).toEqual([expect.objectContaining({ id: key.credentialId })]);
  });

  test('sin huella ni PIN, desde otra web o firmada por otra llave no entra', async () => {
    const { key } = await withPasskey();
    const invalid = { code: 'INVALID_CREDENTIALS' };
    await expect(enter(key, { userVerified: false })).rejects.toMatchObject(invalid);
    await expect(enter(key, { origin: 'https://lumen.example' })).rejects.toMatchObject(invalid);
    await expect(enter(key, { rpId: 'lumen.example' })).rejects.toMatchObject(invalid);
    const { challengeId, options } = await env.identity.passkeys.loginOptions();
    const forged = { ...new VirtualAuthenticator().get(options), id: key.credentialId };
    await expect(
      env.identity.access.signInWithPasskey(challengeId, forged, DEVICE),
    ).rejects.toMatchObject(invalid);
  });

  test('un contador que retrocede (llave copiada) no entra', async () => {
    const { key } = await withPasskey();
    await enter(key, { counter: 10 });
    await expect(enter(key, { counter: 5 })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  test('la firma de un inicio de sesión no se puede repetir', async () => {
    const { key } = await withPasskey();
    const { challengeId, options } = await env.identity.passkeys.loginOptions();
    const response = key.get(options);
    await env.identity.access.signInWithPasskey(challengeId, response, DEVICE);
    await expect(
      env.identity.access.signInWithPasskey(challengeId, response, DEVICE),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });

  test('el reto caduca a los cinco minutos y uno de alta no sirve para entrar', async () => {
    const { account, key } = await withPasskey();
    const { challengeId, options } = await env.identity.passkeys.loginOptions();
    env.clock.advance(300);
    const expired = { code: 'CHALLENGE_EXPIRED' };
    await expect(
      env.identity.access.signInWithPasskey(challengeId, key.get(options), DEVICE),
    ).rejects.toMatchObject(expired);
    const adding = await env.identity.passkeys.registrationOptions(account.id);
    await expect(
      env.identity.access.signInWithPasskey(adding.challengeId, key.get(adding.options), DEVICE),
    ).rejects.toMatchObject(expired);
  });

  test('con la cuenta cerrada por moderación la passkey no abre sesión (TRV-22)', async () => {
    const { account, key } = await withPasskey();
    await env.identity.staff.close(account.id);
    await expect(enter(key)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await env.identity.sessions.openIds(account.id)).toEqual([]);
  });

  test('nadie quita la passkey de otra persona; quitada la propia, deja de abrir', async () => {
    const marta = await withPasskey();
    const { account: other } = await signUp(env, DEVICE, '+34600000002');
    const { passkeys } = env.identity;
    await expect(passkeys.remove(other.id, marta.key.credentialId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await passkeys.remove(marta.account.id, marta.key.credentialId);
    expect(await passkeys.list(marta.account.id)).toEqual([]);
    await expect(enter(marta.key)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  test('reactivar una cuenta congelada pide una passkey propia, no la de otra persona (NUC-25)', async () => {
    const marta = await withPasskey();
    const other = await withPasskey('+34600000002');
    await env.identity.emergency.freeze(
      (await env.identity.sessions.authenticate(marta.tokens.accessToken))!,
    );
    env.clock.advance(60);
    const { sessionId } = await env.identity.verification.start(marta.account.id);
    await env.identity.verification.complete(marta.account.id, sessionId);
    const unfreeze = async (key: VirtualAuthenticator) => {
      const { challengeId, options } = await env.identity.passkeys.loginOptions();
      return env.identity.emergency.unfreeze(marta.account.id, {
        verificationSessionId: sessionId,
        proof: { kind: 'passkey', challengeId, response: key.get(options) },
      });
    };
    await expect(unfreeze(other.key)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await unfreeze(marta.key);
    expect((await env.identity.staff.account(marta.account.id)).status).toBe('activa');
  });
});
