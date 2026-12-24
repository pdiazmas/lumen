import { INVISIBLE } from '@lumen/contracts';

/**
 * Un comercio o una empresa es el mismo aunque cambien las mayúsculas, los acentos, los espacios, la
 * forma de las letras (`ＣＩＮＥ`) o lleve caracteres que no se ven.
 */
export const nameKey = (name: string) =>
  name
    .normalize('NFKD')
    .replace(INVISIBLE, '')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
