import { everyWord, plainContains } from '@lumen/search';
import { or, type SQLWrapper } from 'drizzle-orm';

/** Una palabra sin su plural: «tazas» encuentra «taza» y «colores», «color». */
const singular = (word: string) =>
  word.length > 4 ? word.replace(/(?<=[^aeiou])es$|s$/i, '') : word;

/** Si las columnas `plain` contienen, entre todas, todas las palabras que se buscan. */
export const matching = (text: string, ...columns: SQLWrapper[]) =>
  everyWord(text, (word) => or(...columns.map((column) => plainContains(column, singular(word)))));
