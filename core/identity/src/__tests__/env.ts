import { PLUS_PRODUCTS, simulatedReceipt } from '@lumen/contracts';
import type { Principal } from '../sessions';
import { DEVICE, PHONE, setupIdentity, signUp } from '../testing';

export type IdentityEnv = Awaited<ReturnType<typeof setupIdentity>>;

/** Identidad nueva y vacía para cada prueba del archivo. */
export function freshIdentity(change?: Parameters<typeof setupIdentity>[0]): IdentityEnv {
  const env = {} as IdentityEnv;
  beforeEach(async () => {
    Object.assign(env, await setupIdentity(change));
  });
  afterEach(() => env.close());
  return env;
}

/** Una sesión abierta en la cuenta, como la vería el servidor. */
export async function sessionOf(env: IdentityEnv, accountId: string): Promise<Principal> {
  const { accessToken } = await env.identity.sessions.open(accountId, DEVICE);
  return (await env.identity.sessions.authenticate(accessToken))!;
}

/** Cuenta con nombre de usuario, un segundo más nueva que la anterior; devuelve su identificador. */
export async function namedAccount(env: IdentityEnv, username: string, phone: string) {
  env.clock.advance(1);
  const { account } = await signUp(env, DEVICE, phone);
  await env.identity.usernames.set(account.id, { username, displayName: username });
  return account.id;
}

/** Cuenta verificada con otra comprobación que ya estaba en marcha y sigue sin contestar. */
export async function verifiedWithLate(env: IdentityEnv) {
  const { account } = await signUp(env);
  const { verification } = env.identity;
  const late = await verification.start(account.id);
  const first = await verification.start(account.id);
  await verification.complete(account.id, first.sessionId);
  return { id: account.id, late: late.sessionId };
}

/** Pasa el código con la verificación en dos pasos puesta: falta la contraseña. */
export async function awaitingPassword(env: IdentityEnv): Promise<string> {
  const { challengeId } = await env.identity.otp.start({ contact: PHONE });
  const step = await env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device: DEVICE,
  });
  if (step.status !== 'second_factor_required') throw new Error('se esperaba la contraseña');
  return step.pendingId;
}

/** Compra simulada de un nivel de Plus. */
export const buy = (tier: 'plus' | 'total') => ({
  tier,
  purchase: { platform: 'ios' as const, receipt: simulatedReceipt(PLUS_PRODUCTS[tier]) },
});

/** Una cuenta que la verificación da por menor de edad. */
export async function minor(env: IdentityEnv) {
  const { account } = await signUp(env);
  env.verifier.outcome = 'underage';
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  return account;
}
