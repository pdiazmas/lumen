/**
 * La barra general enseña cuatro pestañas, dos a cada lado del botón central (Pau, 24-12): con
 * tantos pilares ya no caben todos. El resto se abre desde ese botón.
 */

/**
 * Orden de preferencia para ocupar la barra: Inicio y Social a la izquierda, Mensajes y Tienda a la
 * derecha (Pau, 29-12: Mensajes en el sitio de Comida). Los huecos son fijos; si falta alguno, lo
 * ocupa el siguiente de la lista, y Comida es la primera de «Más».
 */
const PREFERRED = ['inicio', 'social', 'mensajes', 'tienda', 'comida', 'banco', 'citas', 'trabajo'];
const SLOTS = 4;

const rank = (key: string) => {
  const at = PREFERRED.indexOf(key);
  return at < 0 ? PREFERRED.length : at;
};

/** Reparte las pestañas entre la barra y el menú en órbita de «Más». */
export function splitBar<T extends { key: string }>(pillars: T[]): { bar: T[]; more: T[] } {
  const ordered = [...pillars].sort((a, b) => rank(a.key) - rank(b.key));
  return { bar: ordered.slice(0, SLOTS), more: ordered.slice(SLOTS) };
}
