import type { AuthResult } from '@lumen/contracts';
import { router } from 'expo-router';
import { useAccessFlow } from '@/state/accessFlow';
import { useSession } from '@/state/session';

const home = ({
  status,
  username,
}: Extract<AuthResult, { status: 'authenticated' }>['account']) => {
  if (status === 'frozen') return '/congelada';
  return username ? '/inicio' : '/usuario';
};

/** Termina el acceso: guarda la sesión o pide la contraseña de dos pasos, y lleva a la siguiente pantalla. */
export async function completeSignIn(result: AuthResult) {
  if (result.status === 'second_factor_required') {
    useAccessFlow.getState().setPending({ id: result.pendingId, hint: result.hint });
    router.push('/dos-pasos');
    return;
  }
  await useSession.getState().signIn(result.tokens, result.account);
  // Volver atrás no enseña los pasos de entrar con la sesión ya abierta.
  if (router.canDismiss()) router.dismissAll();
  router.replace(home(result.account));
  useAccessFlow.getState().reset();
}
