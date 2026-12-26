import { and, sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/** «giro» encuentra a «Giró»: casi nadie pone tildes al buscar (R4B-06). El iPhone curva los apóstrofos. */
const ACCENTED = 'áàâäãåéèêëíìîïóòôöõúùûüñç’';
const PLAIN = "aaaaaaeeeeiiiiooooouuuunc'";

/** Un texto o una columna en minúsculas y sin tildes. */
const plain = (text: SQLWrapper | string) => sql`translate(lower(${text}), ${ACCENTED}, ${PLAIN})`;

/** El texto tal cual dentro de un `like`: «100%» busca un tanto por ciento, no cualquier cosa. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Si la columna contiene todas las palabras del texto, en cualquier orden, sin distinguir tildes ni
 * mayúsculas. Sin ninguna palabra no pone condición.
 */
export const containsWords = (column: SQLWrapper, text: string): SQL | undefined =>
  and(
    ...text
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => sql`${plain(column)} like ${plain(`%${escapeLike(word)}%`)}`),
  );
