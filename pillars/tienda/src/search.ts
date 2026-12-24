/** Minúsculas y sin tildes: «Lámpara» y «lampara» son lo mismo al buscar. */
export const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

const WORDS_MAX = 6;

/** Una palabra sin su plural: «tazas» encuentra «taza» y «colores», «color». */
const singular = (word: string) =>
  word.length > 4 ? word.replace(/(?<=[^aeiou])es$|s$/, '') : word;

/** Lo que se busca, por palabras: tienen que estar todas, en el orden que sea. */
export const searchWords = (query: string) =>
  plain(query).split(/\s+/).filter(Boolean).slice(0, WORDS_MAX).map(singular);
