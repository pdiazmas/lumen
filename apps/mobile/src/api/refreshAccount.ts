import { useSession } from '@/state/session';
import { accountApi } from './identity';

/**
 * Vuelve a pedir la cuenta tras cambiarla: el resto de la app mira la guardada (el bloqueo de
 * emergencia, por ejemplo, mira si hay con qué reactivarla).
 */
export const refreshAccount = async () => {
  useSession.getState().setAccount(await accountApi.me());
};
