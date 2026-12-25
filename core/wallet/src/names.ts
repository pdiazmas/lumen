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

/**
 * Si dos nombres pueden ser de la misma persona: uno lleva todas las palabras del otro, en cualquier
 * orden («Soler, Marta» y «Marta Soler Puig»).
 */
export function isSameName(a: string, b: string): boolean {
  const words = (name: string) =>
    nameKey(name)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length) as [
    string[],
    string[],
  ];
  return short.length > 0 && short.every((word) => long.includes(word));
}
