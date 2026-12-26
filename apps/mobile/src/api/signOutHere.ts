import { SessionSchema, SessionTokensSchema, type SessionTokens } from '@lumen/contracts';
import { z } from 'zod';
import { useSession } from '@/state/session';
import { ApiError, request, WAKE_TIMEOUT_MS } from './client';

/** Lo que se espera al servidor: con la red colgada, la sesión se borra igualmente de aquí. */
const SERVER_WAIT_MS = 4_000;

/**
 * Con los tokens que tenía y no con los de la app: si el servidor está arrancando, sigue y la cierra
 * aunque aquí ya se haya salido (ESP9-10).
 */
async function closeOnServer({ accessToken, refreshToken }: SessionTokens): Promise<void> {
  const close = async (token: string) => {
    const sessions = await request('/v1/account/sessions', {
      token,
      schema: z.array(SessionSchema),
      timeoutMs: WAKE_TIMEOUT_MS,
    });
    const current = sessions.find((s) => s.current);
    if (current)
      await request(`/v1/account/sessions/${encodeURIComponent(current.id)}`, {
        method: 'DELETE',
        token,
      });
  };
  try {
    await close(accessToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
    const renewed = await request('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
      schema: SessionTokensSchema,
    });
    await close(renewed.accessToken);
  }
}

/** Cierra la sesión de este dispositivo, también en el servidor si responde a tiempo. */
export async function signOutHere() {
  const { tokens, signOut } = useSession.getState();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    tokens && closeOnServer(tokens).catch(() => undefined),
    new Promise((resolve) => {
      timer = setTimeout(resolve, SERVER_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  await signOut();
}
