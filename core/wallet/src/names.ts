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
 * Si el nombre escrito puede ser el del titular: uno lleva todas las palabras del otro, en cualquier
 * orden («Soler, Marta» y «Marta Soler Puig»). Con el nombre de pila no basta si el titular tiene más
 * palabras, y sobra como mucho una: una lista de nombres no sirve para ir adivinando quién es.
 */
export function isSameName(holder: string, typed: string): boolean {
  const words = (name: string) =>
    new Set(
      nameKey(name)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean),
    );
  const [own, given] = [words(holder), words(typed)];
  const common = [...given].filter((word) => own.has(word)).length;
  const extra = given.size - common;
  return (
    common >= Math.min(2, Math.max(1, own.size)) &&
    (extra === 0 || (extra === 1 && common === own.size))
  );
}
