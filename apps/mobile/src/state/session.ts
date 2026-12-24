import {
  AccountSchema,
  SessionTokensSchema,
  type Account,
  type SessionTokens,
} from '@lumen/contracts';
import type { z } from 'zod';
import { create } from 'zustand';
import { ApiError, request, type RequestOptions } from '@/api/client';
import { accountStorage, tokenStorage } from './tokenStorage';

interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
  account: Account | null;
  /** La cuenta viene del servidor en esta apertura; si no, es la guardada y se vuelve a pedir. */
  accountFresh: boolean;
  tokens: SessionTokens | null;
  signIn: (tokens: SessionTokens, account: Account) => Promise<void>;
  setAccount: (account: Account) => void;
  signOut: () => Promise<void>;
  restore: () => Promise<void>;
}

export const useSession = create<SessionState>((set) => ({
  status: 'loading',
  account: null,
  accountFresh: false,
  tokens: null,
  async signIn(tokens, account) {
    await tokenStorage.save(tokens);
    set({ status: 'signedIn', tokens, account, accountFresh: true });
    await rememberAccount(account);
  },
  setAccount: (account) => {
    set({ account, accountFresh: true });
    void rememberAccount(account);
  },
  async signOut() {
    await tokenStorage.clear();
    await accountStorage.clear().catch(() => undefined);
    set({ status: 'signedOut', tokens: null, account: null, accountFresh: false });
  },
  async restore() {
    // Si el llavero falla, la app abre sin sesión en vez de quedarse en la pantalla de inicio.
    const tokens = await tokenStorage.load().catch(() => null);
    // La cuenta guardada deja abrir la app sin conexión con el nombre y los chats del móvil
    // (ROB-23b); en cuanto hay red se sustituye por la del servidor.
    const saved = tokens ? await accountStorage.load().catch(() => null) : null;
    const account = AccountSchema.safeParse(saved);
    set({
      status: tokens ? 'signedIn' : 'signedOut',
      tokens,
      account: account.success ? account.data : null,
    });
  },
}));

/** Lo que un pilar guarda en memoria de una persona (su carrito, su dirección) se va con ella. */
export const onSignOut = (clear: () => void) =>
  useSession.subscribe((now, before) => {
    if (before.status === 'signedIn' && now.status === 'signedOut') clear();
  });

/** Guardarla es una comodidad: si el llavero falla, la app sigue igual. */
const rememberAccount = (account: Account) => accountStorage.save(account).catch(() => undefined);

let refreshing: Promise<SessionTokens> | null = null;

/**
 * Renueva los tokens una sola vez aunque varias peticiones caduquen a la vez, y los deja guardados
 * antes de dar la renovación por acabada: quien llegue un instante después ya ve los nuevos.
 */
async function refreshTokens(refreshToken: string): Promise<SessionTokens> {
  const renew = () =>
    request('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
      schema: SessionTokensSchema,
    });
  // Si la respuesta se pierde por el camino, se repite enseguida: el servidor atiende la
  // repetición durante un minuto; más tarde la tomaría por un robo y cerraría la sesión (ROB-20).
  refreshing ??= renew()
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.code === 'NETWORK') return renew();
      throw error;
    })
    .then(async (next) => {
      await tokenStorage.save(next);
      useSession.setState({ tokens: next });
      return next;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * Ejecuta una llamada con el token de acceso. Si ha caducado, renueva y repite una vez. Solo se
 * cierra la sesión si el servidor rechaza la renovación (401 o 403): un fallo de red o del servidor
 * al renovar, o un error de la llamada repetida (un 404), no echan a nadie.
 */
export async function withSession<R>(call: (accessToken: string) => Promise<R>): Promise<R> {
  const { tokens, signOut } = useSession.getState();
  if (!tokens) throw new ApiError('UNAUTHENTICATED', 'Inicia sesión para continuar.', 401);
  try {
    return await call(tokens.accessToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
  }
  // Otra petición ya ha renovado mientras esta fallaba: se repite con los tokens nuevos. Renovar
  // otra vez con el token viejo haría que el servidor lo tomara por robado y cerrara la sesión.
  const current = useSession.getState().tokens;
  if (current && current.refreshToken !== tokens.refreshToken) return call(current.accessToken);
  let next: SessionTokens;
  try {
    next = await refreshTokens(tokens.refreshToken);
  } catch (refreshError) {
    const rejected = refreshError instanceof ApiError && [401, 403].includes(refreshError.status);
    if (rejected) await signOut();
    throw refreshError;
  }
  return call(next.accessToken);
}

/** Petición JSON con la sesión actual. */
export function authedRequest<T extends z.ZodType = z.ZodVoid>(
  path: string,
  options: Omit<RequestOptions<T>, 'token'> = {},
): Promise<z.infer<T>> {
  return withSession((token) => request(path, { ...options, token }));
}
