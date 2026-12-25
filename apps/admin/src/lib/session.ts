const TOKEN = 'lumen.staff';
const OWNER = 'lumen.staff.member';
const DRAFT = 'lumen.borrador.';

/** La última vez que el servidor atendió a esta sesión: desde ahí cuenta sus minutos sin uso. */
export const activity = { at: Date.now() };

/**
 * Sesión del personal. Vive solo en esta pestaña (sessionStorage): se borra al cerrarla y la CSP
 * estricta impide scripts ajenos que puedan leerla.
 */
export const staffToken = {
  get: (): string | null => sessionStorage.getItem(TOKEN),
  /** Si entra otra persona en la misma pestaña, no encuentra nada de la anterior. */
  open: (token: string, memberId: string) => {
    if (sessionStorage.getItem(OWNER) !== memberId) sessionStorage.clear();
    sessionStorage.setItem(OWNER, memberId);
    sessionStorage.setItem(TOKEN, token);
  },
  /** La sesión ha caducado: los borradores se quedan para cuando vuelva a entrar. */
  expire: () => sessionStorage.removeItem(TOKEN),
  /** Sale quien estaba: no queda nada suyo. */
  close: () => sessionStorage.clear(),
};

/** Lo que se está escribiendo en cada caso. */
export const drafts = {
  get: (key: string): string => sessionStorage.getItem(DRAFT + key) ?? '',
  set: (key: string, text: string) =>
    text ? sessionStorage.setItem(DRAFT + key, text) : sessionStorage.removeItem(DRAFT + key),
};

/** Dónde entrar para volver después a la página en la que se está. */
export const signInPath = (why: Record<string, string> = {}) => {
  const { pathname, search } = window.location;
  return `/entrar?${new URLSearchParams({ ...why, volver: pathname + search })}`;
};

/** Página del panel a la que volver tras entrar; nada que lleve fuera de él. */
export function insidePath(path: string | null): string {
  const url = path ? URL.parse(path, window.location.origin) : null;
  return url?.origin === window.location.origin ? url.pathname + url.search : '/';
}
