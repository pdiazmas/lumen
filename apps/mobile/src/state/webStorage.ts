import { tabStorage } from './tabStorage';

/** Esta pestaña no recuerda la sesión: lo suyo se va con ella. */
const SHORT = 'lumen.corta';

/** ¿La sesión sigue abierta al cerrar el navegador? Sí, salvo que se diga que no al entrar (D-289). */
export const isRemembered = () => sessionStorage.getItem(SHORT) === null;

export function setRemembered(on: boolean): void {
  if (on) sessionStorage.removeItem(SHORT);
  else sessionStorage.setItem(SHORT, '1');
}

/** Dónde guarda esta pestaña lo que en el móvil va al llavero. */
export const webStorage = async (): Promise<Storage> =>
  isRemembered() ? localStorage : tabStorage();
