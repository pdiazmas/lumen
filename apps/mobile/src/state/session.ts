import {
  AccountSchema,
  SessionTokensSchema,
  type Account,
  type SessionTokens,
} from '@lumen/contracts';
import { AppState, Platform } from 'react-native';
import type { z } from 'zod';
import { create } from 'zustand';
import { ApiError, request, type RequestOptions } from '@/api/client';
import { inRefreshTurn, onOtherTab } from './acrossTabs';
import { accountStorage, SESSION_KEY, tokenStorage } from './tokenStorage';

interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
  account: Account | null;
  /** La cuenta viene del servidor en esta apertura; si no, es la guardada y se vuelve a pedir. */
  accountFresh: boolean;
  tokens: SessionTokens | null;
  /** La ha cerrado el servidor (desde otro dispositivo, o al recuperar la cuenta): se dice al salir. */
  expelled: boolean;
  signIn: (tokens: SessionTokens, account: Account) => Promise<void>;
  setAccount: (account: Account) => void;
  /** `expelled`: la ha cerrado el servidor, no la persona. */
  signOut: (options?: { expelled?: boolean }) => Promise<void>;
  restore: () => Promise<void>;
}

/**
 * Sube cada vez que alguien entra o sale. Una respuesta que se pidió con otro número es de otra
 * persona (o de antes de salir) y se tira: ni se enseña ni se guarda.
 */
let turn = 0;

const staleSession = () =>
  new ApiError('UNAUTHENTICATED', 'La sesión ha cambiado mientras se esperaba.', 401);

export const useSession = create<SessionState>((set) => ({
  status: 'loading',
  account: null,
  accountFresh: false,
  tokens: null,
  expelled: false,
  async signIn(tokens, account) {
    turn += 1;
    set({ status: 'signedIn', tokens, account, accountFresh: true, expelled: false });
    await Promise.all([rememberTokens(tokens), rememberAccount(account)]);
  },
  setAccount: (account) => {
    set({ account, accountFresh: true });
    void rememberAccount(account);
  },
  async signOut({ expelled = false } = {}) {
    turn += 1;
    // Aunque falle el llavero, se sale: si no, la app seguiría dentro con una sesión ya cerrada.
    await Promise.allSettled([tokenStorage.clear(), accountStorage.clear()]);
    set({ status: 'signedOut', tokens: null, account: null, accountFresh: false, expelled });
  },
  async restore() {
    // Si el llavero falla, la app abre sin sesión en vez de quedarse en la pantalla de inicio. Lo
    // guardado no se toca: se vuelve a leer al volver a la app.
    keychain.unread = false;
    const raw = await tokenStorage.load().catch(() => {
      keychain.unread = true;
      return null;
    });
    const stored = SessionTokensSchema.safeParse(raw);
    // Unos tokens con otro formato (otra versión de la app) dejarían la app abierta y todo fallando.
    const tokens = stored.success ? stored.data : null;
    if (!tokens && !keychain.unread) await tokenStorage.clear().catch(() => undefined);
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

/** Lo que el llavero no ha dejado hacer (con el móvil bloqueado no se abre), para repetirlo. */
const keychain = { unread: false, unsaved: false };

/**
 * Guardar es para la próxima vez que se abra la app: si el llavero falla, esta sesión sigue con lo
 * que tiene en memoria y se vuelve a guardar al volver a la app.
 */
async function rememberTokens(tokens: SessionTokens) {
  keychain.unsaved = false;
  await tokenStorage.save(tokens).catch(() => {
    keychain.unsaved = true;
  });
}

AppState.addEventListener('change', (state) => {
  if (state !== 'active') return;
  const { status, tokens, restore } = useSession.getState();
  if (keychain.unsaved && tokens) void rememberTokens(tokens);
  if (keychain.unread && status === 'signedOut') void restore();
});

/**
 * Otra pestaña del navegador ha renovado los tokens: valen los suyos. Si allí se ha salido o ha
 * entrado alguien, esta se recarga: así no queda en memoria nada de la sesión anterior.
 */
onOtherTab(SESSION_KEY, (raw) => {
  const stored = SessionTokensSchema.safeParse(raw && JSON.parse(raw));
  const signedIn = useSession.getState().status === 'signedIn';
  if (stored.success && signedIn) useSession.setState({ tokens: stored.data });
  else if (stored.success !== signedIn) window.location.reload();
});

/** Los tokens que ha guardado otra pestaña mientras esta esperaba su turno para renovar. */
async function renewedElsewhere(refreshToken: string): Promise<SessionTokens | null> {
  const stored = SessionTokensSchema.safeParse(await tokenStorage.load().catch(() => null));
  return stored.success && stored.data.refreshToken !== refreshToken ? stored.data : null;
}

const rememberAccount = (account: Account) => accountStorage.save(account).catch(() => undefined);

let refreshing: { turn: number; tokens: Promise<SessionTokens> } | null = null;

/**
 * Renueva los tokens una sola vez aunque varias peticiones caduquen a la vez, y los deja puestos y
 * guardados antes de darla por acabada: quien llegue un instante después ya ve los nuevos.
 */
async function refreshTokens(refreshToken: string): Promise<SessionTokens> {
  const renew = () =>
    request('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
      schema: SessionTokensSchema,
    });
  // Si la respuesta se pierde por el camino, se repite enseguida: el servidor anula lo que entregó
  // y vuelve a darlo (ROB-20).
  const own = turn;
  if (refreshing?.turn === own) return refreshing.tokens;
  const tokens = inRefreshTurn(async () => {
    const next =
      (Platform.OS === 'web' && (await renewedElsewhere(refreshToken))) ||
      (await renew().catch((error: unknown) => {
        if (error instanceof ApiError && error.code === 'NETWORK') return renew();
        throw error;
      }));
    if (own !== turn) throw staleSession();
    useSession.setState({ tokens: next });
    await rememberTokens(next);
    return next;
  }).finally(() => {
    if (refreshing?.tokens === tokens) refreshing = null;
  });
  refreshing = { turn: own, tokens };
  return tokens;
}

/**
 * Ejecuta una llamada con el token de acceso. Si ha caducado, renueva y repite una vez. Solo se
 * cierra la sesión si el servidor rechaza la renovación (401 o 403): un fallo de red o del servidor
 * al renovar, o un error de la llamada repetida (un 404), no echan a nadie.
 */
export async function withSession<R>(call: (accessToken: string) => Promise<R>): Promise<R> {
  const { tokens, signOut } = useSession.getState();
  if (!tokens) throw new ApiError('UNAUTHENTICATED', 'Inicia sesión para continuar.', 401);
  const own = turn;
  /** Lo que llega tras cambiar de cuenta no es para quien está ahora delante. */
  const mine = async (token: string) => {
    const result = await call(token);
    if (own !== turn) throw staleSession();
    return result;
  };
  try {
    return await mine(tokens.accessToken);
  } catch (error) {
    if (own !== turn || !(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') {
      throw error;
    }
  }
  // Otra petición ya ha renovado mientras esta fallaba: se repite con los tokens nuevos. Renovar
  // otra vez con el token viejo haría que el servidor lo tomara por robado y cerrara la sesión.
  const current = useSession.getState().tokens;
  if (current && current.refreshToken !== tokens.refreshToken) return mine(current.accessToken);
  let next: SessionTokens;
  try {
    next = await refreshTokens(tokens.refreshToken);
  } catch (refreshError) {
    // `INTERNAL` es una respuesta que no ha escrito LUMEN (un cortafuegos): no dice nada de la sesión.
    const rejected =
      refreshError instanceof ApiError &&
      refreshError.code !== 'INTERNAL' &&
      [401, 403].includes(refreshError.status);
    if (rejected && own === turn) {
      await signOut({ expelled: true });
    }
    throw refreshError;
  }
  return mine(next.accessToken);
}

/** Petición JSON con la sesión actual. */
export function authedRequest<T extends z.ZodType = z.ZodVoid>(
  path: string,
  options: Omit<RequestOptions<T>, 'token'> = {},
): Promise<z.infer<T>> {
  return withSession((token) => request(path, { ...options, token }));
}
