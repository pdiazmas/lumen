import { isRemembered } from './webStorage';

/**
 * Las pestañas de una sesión que se recuerda comparten los tokens. Renovan por turnos: dos a la vez
 * con el mismo token parecerían un robo y el servidor cerraría la sesión.
 */
export async function inRefreshTurn<T>(run: () => Promise<T>): Promise<T> {
  if (!navigator.locks || !isRemembered()) return run();
  return navigator.locks.request('lumen.renovar', run) as Promise<T>;
}

export function onOtherTab(key: string, changed: (raw: string | null) => void): void {
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage || !isRemembered()) return;
    // `key` nula: se ha vaciado todo desde los ajustes del navegador.
    if (event.key === key || event.key === null) changed(event.newValue);
  });
}
