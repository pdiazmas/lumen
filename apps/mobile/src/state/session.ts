import { SessionTokensSchema, type Account, type SessionTokens } from '@lumen/contracts';
import type { z } from 'zod';
import { create } from 'zustand';
import { ApiError, request, type RequestOptions } from '@/api/client';
import { tokenStorage } from './tokenStorage';

interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
  account: Account | null;
  tokens: SessionTokens | null;
  signIn: (tokens: SessionTokens, account: Account) => Promise<void>;
  setAccount: (account: Account) => void;
  signOut: () => Promise<void>;
  restore: () => Promise<void>;
}

export const useSession = create<SessionState>((set) => ({
  status: 'loading',
  account: null,
  tokens: null,
  async signIn(tokens, account) {
    await tokenStorage.save(tokens);
    set({ status: 'signedIn', tokens, account });
  },
  setAccount: (account) => set({ account }),
  async signOut() {
    await tokenStorage.clear();
    set({ status: 'signedOut', tokens: null, account: null });
  },
  async restore() {
    const tokens = await tokenStorage.load();
    set({ status: tokens ? 'signedIn' : 'signedOut', tokens });
  },
}));

let refreshing: Promise<SessionTokens> | null = null;

/** Renueva los tokens una sola vez aunque varias peticiones caduquen a la vez. */
async function refreshTokens(refreshToken: string): Promise<SessionTokens> {
  refreshing ??= request('/v1/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
    schema: SessionTokensSchema,
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Ejecuta una llamada con el token de acceso. Si ha caducado, renueva y repite una vez. */
export async function withSession<R>(call: (accessToken: string) => Promise<R>): Promise<R> {
  const { tokens, signOut } = useSession.getState();
  if (!tokens) throw new ApiError('UNAUTHENTICATED', 'Inicia sesión para continuar.', 401);
  try {
    return await call(tokens.accessToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
    try {
      const next = await refreshTokens(tokens.refreshToken);
      await tokenStorage.save(next);
      useSession.setState({ tokens: next });
      return await call(next.accessToken);
    } catch (refreshError) {
      await signOut();
      throw refreshError;
    }
  }
}

/** Petición JSON con la sesión actual. */
export function authedRequest<T extends z.ZodType = z.ZodVoid>(
  path: string,
  options: Omit<RequestOptions<T>, 'token'> = {},
): Promise<z.infer<T>> {
  return withSession((token) => request(path, { ...options, token }));
}
