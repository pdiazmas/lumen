import type { AuthResult } from '@lumen/contracts';
import { router } from 'expo-router';
import { useAccessFlow } from '@/state/accessFlow';
import { limitedHome } from '@/state/limits';
import { useSession } from '@/state/session';

/** Termina el acceso: guarda la sesión o pide la contraseña de dos pasos, y lleva a la siguiente pantalla. */
export async function completeSignIn(result: AuthResult) {
  if (result.status === 'second_factor_required') {
    useAccessFlow.getState().setPending({
      id: result.pendingId,
      hint: result.hint,
      username: result.username ?? null,
    });
    router.push('/dos-pasos');
    return;
  }
  await useSession.getState().signIn(result.tokens, result.account);
  // Volver atrás no enseña los pasos de entrar con la sesión ya abierta.
  if (router.canDismiss()) router.dismissAll();
  router.replace(limitedHome(result.account) ?? '/inicio');
  useAccessFlow.getState().reset();
}
