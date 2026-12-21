import { accountApi, currentDevice } from '@/api/identity';
import { createPasskey } from '@/api/passkeys';

/** Registra una passkey nueva en este dispositivo (NUC-03). */
export async function addPasskeyHere() {
  const { challengeId, options } = await accountApi.passkeyOptions();
  await accountApi.addPasskey(challengeId, currentDevice().name, await createPasskey(options));
}
