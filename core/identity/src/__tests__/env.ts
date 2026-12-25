import { PLUS_PRODUCTS, simulatedReceipt } from '@lumen/contracts';
import type { Principal } from '../sessions';
import { DEVICE, setupIdentity, signUp } from '../testing';

export type IdentityEnv = Awaited<ReturnType<typeof setupIdentity>>;

/** Identidad nueva y vacía para cada prueba del archivo. */
export function freshIdentity(): IdentityEnv {
  const env = {} as IdentityEnv;
  beforeEach(async () => {
    Object.assign(env, await setupIdentity());
  });
  afterEach(() => env.close());
  return env;
}

/** Una sesión abierta en la cuenta, como la vería el servidor. */
export async function sessionOf(env: IdentityEnv, accountId: string): Promise<Principal> {
  const { accessToken } = await env.identity.sessions.open(accountId, DEVICE);
  return (await env.identity.sessions.authenticate(accessToken))!;
}

/** Cuenta con nombre de usuario; devuelve su identificador. */
export async function namedAccount(env: IdentityEnv, username: string, phone: string) {
  const { account } = await signUp(env, DEVICE, phone);
  await env.identity.usernames.set(account.id, { username, displayName: username });
  return account.id;
}

/** Compra simulada de un nivel de Plus. */
export const buy = (tier: 'plus' | 'total') => ({
  tier,
  purchase: { platform: 'ios' as const, receipt: simulatedReceipt(PLUS_PRODUCTS[tier]) },
});
