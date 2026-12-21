import type { AuthResult } from '@lumen/contracts';
import { router } from 'expo-router';
import { useAccessFlow } from '@/state/accessFlow';
import { useSession } from '@/state/session';

/** Termina el acceso: guarda la sesión o pide la contraseña de dos pasos, y lleva a la siguiente pantalla. */
export async function completeSignIn(result: AuthResult) {
  if (result.status === 'second_factor_required') {
    useAccessFlow.getState().setPending({ id: result.pendingId, hint: result.hint });
    router.push('/dos-pasos');
    return;
  }
  await useSession.getState().signIn(result.tokens, result.account);
  useAccessFlow.getState().reset();
  router.replace(result.account.username ? '/inicio' : '/usuario');
}
