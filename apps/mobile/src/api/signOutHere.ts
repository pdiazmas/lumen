import { useSession } from '@/state/session';
import { accountApi } from './identity';

/** Lo que se espera al servidor: con la red colgada, la sesión se borra igualmente de aquí. */
const SERVER_WAIT_MS = 4_000;

async function closeOnServer() {
  const current = (await accountApi.sessions()).find((s) => s.current);
  if (current) await accountApi.closeSession(current.id);
}

/** Cierra la sesión de este dispositivo, también en el servidor si responde a tiempo. */
export async function signOutHere() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    closeOnServer().catch(() => undefined),
    new Promise((resolve) => {
      timer = setTimeout(resolve, SERVER_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  await useSession.getState().signOut();
}
