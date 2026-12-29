import { LINK_ALPHABET } from '@lumen/contracts';
import { randomInt } from 'node:crypto';

/** Código al azar para copiar a mano de un aparato a otro. */
export const linkCode = (length: number): string =>
  Array.from({ length }, () => LINK_ALPHABET[randomInt(LINK_ALPHABET.length)]).join('');
