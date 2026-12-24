/**
 * La barra inferior enseña cuatro pilares, dos a cada lado del botón central (Pau, 24-12): con
 * tantos pilares ya no caben todos. El resto se abre desde ese botón.
 */

/** Orden de preferencia para ocupar la barra. Un pilar que no está aquí va al final. */
const PREFERRED = ['inicio', 'social', 'tienda', 'comida', 'banco', 'citas', 'trabajo'];
const SLOTS = 4;

const rank = (key: string) => {
  const at = PREFERRED.indexOf(key);
  return at < 0 ? PREFERRED.length : at;
};

/**
 * Reparte los pilares entre la barra y la hoja de «Más». El último hueco es para el pilar de
 * «Más» que se abrió por última vez (`recent`): así el pilar en el que se está siempre se ve
 * marcado en la barra.
 */
export function splitBar<T extends { key: string }>(
  pillars: T[],
  recent: string | null,
): { bar: T[]; more: T[] } {
  const ordered = [...pillars].sort((a, b) => rank(a.key) - rank(b.key));
  if (ordered.length <= SLOTS) return { bar: ordered, more: [] };
  const fixed = ordered.slice(0, SLOTS - 1);
  const rest = ordered.slice(SLOTS - 1);
  const last = rest.find((p) => p.key === recent) ?? rest[0]!;
  return { bar: [...fixed, last], more: rest.filter((p) => p !== last) };
}
