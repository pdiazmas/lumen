import { and, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/**
 * Un texto o una columna en minúsculas y sin tildes: «giro» encuentra a «Giró», que casi nadie las pone
 * al buscar (R4B-06), y el iPhone curva los apóstrofos. Las dos tablas de letras van escritas en la
 * consulta, no como parámetros: así también vale para definir una columna calculada.
 */
export const plain = (text: SQLWrapper | string) =>
  sql`translate(lower(${text}), 'áàâäãåéèêëíìîïóòôöõúùûüñç’', 'aaaaaaeeeeiiiiooooouuuunc''')`;

/** Si una columna que ya se guarda con `plain` contiene la palabra: sin recalcularla en cada fila. */
export const plainContains = (column: SQLWrapper, word: string) =>
  sql`${column} like ${plain(`%${escapeLike(word)}%`)}`;

/** El texto tal cual dentro de un `like`: «100%» busca un tanto por ciento, no cualquier cosa. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/** `found` de cada palabra del texto: todas tienen que estar, cada una donde sea. Sin palabras, nada. */
export const everyWord = (text: string, found: (word: string) => SQL | undefined) =>
  and(...text.split(/\s+/).filter(Boolean).map(found));

/**
 * Si las columnas contienen, entre todas, todas las palabras del texto, en cualquier orden, sin distinguir tildes ni
 * mayúsculas. Sin ninguna palabra no pone condición.
 */
export const containsWords = (columns: SQLWrapper | SQLWrapper[], text: string) =>
  everyWord(text, (word) =>
    or(...[columns].flat().map((column) => plainContains(plain(column), word))),
  );
