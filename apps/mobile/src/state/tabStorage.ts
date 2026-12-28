const TAB_KEY = 'lumen.tab';
/** Lo que tarda como mucho en soltarse la página anterior al recargar. */
const RELOAD_GRACE_MS = 1000;

/** Se queda con esta pestaña hasta que se cierra o se recarga. Falla si otra tiene su mismo número. */
const hold = (id: string) =>
  new Promise<void>((resolve, reject) => {
    navigator.locks
      .request(`${TAB_KEY}.${id}`, { signal: AbortSignal.timeout(RELOAD_GRACE_MS) }, () => {
        resolve();
        return new Promise<never>(() => undefined);
      })
      .catch(reject);
  });

async function claim(): Promise<void> {
  // Navegador antiguo o página sin HTTPS: no hay turnos entre pestañas.
  if (!navigator.locks) return;
  const known = sessionStorage.getItem(TAB_KEY);
  if (known) {
    try {
      return await hold(known);
    } catch {
      sessionStorage.clear();
    }
  }
  const id = crypto.randomUUID();
  sessionStorage.setItem(TAB_KEY, id);
  await hold(id);
}

let claimed: Promise<void> | null = null;

/**
 * Lo que se guarda en el navegador: aguanta una recarga y se pierde al cerrar la pestaña (D-278).
 * Duplicar una pestaña copia lo guardado: la copia empieza vacía, porque dos pestañas renovando la
 * misma sesión parecerían un robo y el servidor cerraría las dos.
 */
export async function tabStorage(): Promise<Storage> {
  claimed ??= claim();
  await claimed;
  return sessionStorage;
}
