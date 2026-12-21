const KEY = 'lumen.staff';

/**
 * Token de la sesión del personal. Vive solo en esta pestaña (sessionStorage): se borra al
 * cerrarla y la CSP estricta impide scripts ajenos que puedan leerlo.
 */
export const staffToken = {
  get: (): string | null => sessionStorage.getItem(KEY),
  set: (token: string) => sessionStorage.setItem(KEY, token),
  clear: () => sessionStorage.removeItem(KEY),
};
