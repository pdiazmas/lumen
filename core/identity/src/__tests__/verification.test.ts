import { signUp } from '../testing';
import { freshIdentity, type IdentityEnv } from './env';

const env = freshIdentity();

async function verifyWith(outcome: IdentityEnv['verifier']['outcome']) {
  env.verifier.outcome = outcome;
  const { account } = await signUp(env);
  const { sessionId } = await env.identity.verification.start(account.id);
  const result = await env.identity.verification.complete(account.id, sessionId);
  return { account, result };
}

describe('verificación de identidad y edad (NUC-05, NUC-06, NUC-07)', () => {
  test('aprobada y mayor de edad: insignia de verificado', async () => {
    const { account, result } = await verifyWith('approved');
    expect(result.verification).toBe('approved');
    await expect(env.identity.verification.assertVerified(account.id)).resolves.toBeUndefined();
  });

  test('documento válido pero menor de edad: nunca se aprueba', async () => {
    const { account, result } = await verifyWith('underage');
    expect(result.verification).toBe('underage');
    await expect(env.identity.verification.assertVerified(account.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    // El resultado es definitivo: no se borra pidiendo otra verificación (SEG-47).
    await expect(env.identity.verification.start(account.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  test.each([
    ['rejected', 'rejected'],
    ['needs_review', 'pending'],
  ] as const)('resultado %s → estado %s', async (outcome, state) => {
    expect((await verifyWith(outcome)).result.verification).toBe(state);
  });

  test('mientras una persona la revisa, volver a empezar sigue con la misma', async () => {
    env.verifier.outcome = 'needs_review';
    const { account } = await signUp(env);
    const first = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, first.sessionId);
    expect(await env.identity.verification.start(account.id)).toEqual(first);
    expect(await env.identity.staff.verificationHistory(account.id)).toHaveLength(1);
  });

  test('no se puede completar la sesión de verificación de otra cuenta', async () => {
    const mine = await signUp(env);
    const { sessionId } = await env.identity.verification.start(mine.account.id);
    await expect(
      env.identity.verification.complete('01900000-0000-7000-8000-000000000000', sessionId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
