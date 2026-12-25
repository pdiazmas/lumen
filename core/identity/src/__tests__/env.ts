import { PLUS_PRODUCTS, simulatedReceipt } from '@lumen/contracts';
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
