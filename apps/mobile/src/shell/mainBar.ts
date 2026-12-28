/**
 * La barra de pilares enseña cuatro pilares, dos a cada lado del botón central (Pau, 24-12): con
 * tantos pilares ya no caben todos. El resto se abre desde ese botón.
 */

/**
 * Orden de preferencia para ocupar la barra: Inicio y Social a la izquierda, Comida y Tienda a la
 * derecha. Los huecos son fijos; si falta alguno de esos pilares, lo ocupa el siguiente de la lista.
 */
const PREFERRED = ['inicio', 'social', 'comida', 'tienda', 'banco', 'citas', 'trabajo'];
const SLOTS = 4;

const rank = (key: string) => {
  const at = PREFERRED.indexOf(key);
  return at < 0 ? PREFERRED.length : at;
};

/** Reparte los pilares entre la barra y el menú en órbita de «Más». */
export function splitBar<T extends { key: string }>(pillars: T[]): { bar: T[]; more: T[] } {
  const ordered = [...pillars].sort((a, b) => rank(a.key) - rank(b.key));
  return { bar: ordered.slice(0, SLOTS), more: ordered.slice(SLOTS) };
}
