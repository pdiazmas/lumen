import { CONFIRMATION_TTL_SECONDS } from '../confirmation';
import { DEVICE, setupIdentity, signUp } from '../testing';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

const principalOf = async (accessToken: string) =>
  (await env.identity.sessions.authenticate(accessToken))!;
async function pair() {
  return [await signUp(env), await signUp(env, DEVICE, '+34600000002')] as const;
}

describe('cada cuenta solo toca lo suyo (SEC-11)', () => {
  test('desbloquear quita solo mi bloqueo, no el que otra persona me puso', async () => {
    const [marta, adrian] = (await pair()).map((s) => s.account.id) as [string, string];
    await env.identity.blocks.block(marta, adrian);
    await env.identity.blocks.unblock(adrian, marta);
    expect(await env.identity.blocks.isBlockedBetween(marta, adrian)).toBe(true);
    expect(await env.identity.blocks.list(adrian)).toEqual([]);
  });

  test('bloquear a una cuenta que no existe avisa', async () => {
    const [marta] = await pair();
    await expect(
      env.identity.blocks.block(marta.account.id, '01900000-0000-7000-8000-000000000000'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('confirmar en un aparato no confirma los demás', async () => {
    const phone = await signUp(env);
    const ipad = await signUp(env, { name: 'iPad', platform: 'ios' });
    const [me, other] = [
      await principalOf(phone.tokens.accessToken),
      await principalOf(ipad.tokens.accessToken),
    ];
    env.clock.advance(CONFIRMATION_TTL_SECONDS);
    const { challengeId } = await env.identity.confirmation.start(me);
    await env.identity.confirmation.confirm(me, challengeId, env.sender.lastCode());
    await env.identity.confirmation.assertRecent(me);
    await expect(env.identity.confirmation.assertRecent(other)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
    });
  });

  test('si este servidor no puede escribir a ningún contacto, la confirmación lo dice', async () => {
    const { tokens } = await signUp(env);
    const me = await principalOf(tokens.accessToken);
    jest.replaceProperty(env.sender, 'channels', ['email'] as never);
    await expect(env.identity.confirmation.start(me)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('el selfie de otra persona no reactiva mi cuenta (NUC-25)', async () => {
    const [marta, adrian] = await pair();
    await env.identity.secondFactor.enable(marta.account.id, { password: 'castillo-gardeny-1' });
    await env.identity.emergency.freeze(await principalOf(marta.tokens.accessToken));
    env.clock.advance(60);
    const { sessionId } = await env.identity.verification.start(adrian.account.id);
    await env.identity.verification.complete(adrian.account.id, sessionId);
    await expect(
      env.identity.emergency.unfreeze(marta.account.id, {
        verificationSessionId: sessionId,
        proof: { kind: 'password', password: 'castillo-gardeny-1' },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('un selfie de menor de edad tampoco la reactiva, y una activa no tiene qué reactivar', async () => {
    const { account, tokens } = await signUp(env);
    const proof = { kind: 'password' as const, password: 'castillo-gardeny-1' };
    await env.identity.secondFactor.enable(account.id, { password: proof.password });
    await expect(
      env.identity.emergency.unfreeze(account.id, { verificationSessionId: 'fake_x', proof }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await env.identity.emergency.freeze(await principalOf(tokens.accessToken));
    env.clock.advance(60);
    env.verifier.outcome = 'underage';
    const { sessionId } = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, sessionId);
    await expect(
      env.identity.emergency.unfreeze(account.id, { verificationSessionId: sessionId, proof }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('borrar mi cuenta deja la de los demás y mi teléfono libre para una nueva (NUC-17)', async () => {
    const [marta, adrian] = await pair();
    await env.identity.privacy.deleteAccount(marta.account.id);
    expect(await env.identity.sessions.authenticate(marta.tokens.accessToken)).toBeNull();
    expect(await env.identity.sessions.authenticate(adrian.tokens.accessToken)).not.toBeNull();
    const again = await signUp(env);
    expect(again.created).toBe(true);
    expect(again.account.id).not.toBe(marta.account.id);
  });

  test('pedir otra comprobación no quita la insignia a quien ya la tiene (NUC-07)', async () => {
    const { account } = await signUp(env);
    const verify = async () => {
      const { sessionId } = await env.identity.verification.start(account.id);
      return env.identity.verification.complete(account.id, sessionId);
    };
    await verify();
    env.verifier.outcome = 'rejected';
    await verify();
    await expect(env.identity.verification.assertVerified(account.id)).resolves.toBeUndefined();
  });

  test('rechazar en revisión manual deja la cuenta rechazada y sin acceso a los pilares de adultos', async () => {
    const { account } = await signUp(env);
    env.verifier.outcome = 'needs_review';
    const { sessionId } = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, sessionId);
    await env.identity.staff.decideKyc(sessionId, { outcome: 'rechazar' });
    expect((await env.identity.staff.account(account.id)).verification).toBe('rejected');
    await expect(env.identity.verification.assertVerified(account.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
