/** Sin mayúsculas ni acentos, para buscar en lo que ya está en pantalla. */
export const plainText = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
