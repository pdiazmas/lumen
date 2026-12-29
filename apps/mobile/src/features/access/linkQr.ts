import { LINK_CODE_LENGTH } from '@lumen/contracts';

/**
 * Lo que lleva el QR de «Entrar con tu móvil». No es un enlace a propósito: solo lo entiende el
 * lector de la app, así que nadie puede hacer que se apruebe algo mandando una dirección (D-290).
 */
const PREFIX = 'lumen-vincular';

/** Como se escribe a mano: en mayúsculas y sin espacios ni guiones. */
export const cleanCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** El código en dos bloques, que se lee y se copia mejor. */
export const formatCode = (code: string) =>
  `${code.slice(0, LINK_CODE_LENGTH / 2)}-${code.slice(LINK_CODE_LENGTH / 2)}`;

/** `chatsKey`: la clave con la que el móvil cifra la de los chats. Nunca pasa por el servidor. */
export const linkQr = (code: string, chatsKey: string) => [PREFIX, code, chatsKey].join(':');

export function readLinkQr(data: string): { code: string; chatsKey: string } | null {
  const [prefix, code, chatsKey] = data.split(':');
  return prefix === PREFIX && code && chatsKey ? { code, chatsKey } : null;
}
