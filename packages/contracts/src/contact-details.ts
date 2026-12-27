/**
 * Teléfonos, enlaces, cuentas bancarias y usuarios de otras redes en un texto que leen desconocidos.
 * En Citas no se admiten antes del match: es como empiezan casi todas las estafas (CIT-24).
 */

/** Horas y años sueltos: con ellos, «de 9:30 a 14:00, desde 2019» parecería un teléfono. */
const NOT_PHONES =
  /(?<!\d[\s.:]{0,2})(?:(?:[01]?\d|2[0-3])[.:][0-5]\d|(?:19|20)\d{2})(?![\s.:]{0,2}\d)/gu;
/** Nueve cifras o más, aunque vayan separadas. */
const PHONE = /(?:\d[\s.\-()/_,·|]{0,3}){9,}/u;
/**
 * Terminación en minúsculas: «Lleida.Me gusta» es un punto sin espacio. Las que también son palabras
 * solo cuentan al final o con una barra detrás.
 */
const LINK =
  /[Hh][Tt]{2}[Pp][Ss]?:|[Ww]{3}\.|[\p{L}\d-]+\.(?:(?:app|cat|com|COM|ee|es|eu|fr|gg|info|io|link|ly|net|org|page|xyz)(?![\p{L}\d])|(?:be|de|me)(?=\/|\s*$))/u;
/** Un correo o un usuario. «Tod@s» no llega a tres letras. */
const USER = /[@＠][\p{L}\d._]{3,}/u;
/** El nombre de una red y detrás algo que no es una palabra corriente, o lo último del texto. */
const NETWORK_USER =
  /(?<!\p{L})(?:ig|insta(?:gram)?|onlyfans|snap(?:chat)?|telegram|tg|tiktok|twitter|wasap|whatsapp)(?:\s*[:=]\s*[\p{L}\d._]{3,}\s*$|\s*[:=]?\s*(?=[\p{L}\d._]*[._\d][\p{L}\d_])(?=[\d._]*\p{L})[\p{L}\d_][\p{L}\d._]{3,})/iu;
const IBAN = /(?<![\p{L}\d])[A-Z]{2}\d{2}(?:[\s.-]?[A-Z\d]){11,30}/iu;
const IBAN_MIN = 15;
const IBAN_DIGITS_MIN = 10;

/** El resto de dividir entre 97 de un IBAN bien escrito es 1 (ISO 13616). */
const isIban = (code: string) =>
  code.replace(/\D/gu, '').length >= IBAN_DIGITS_MIN &&
  [...(code.slice(4) + code.slice(0, 4))].reduce(
    (rest, char) => Number(`${rest}${parseInt(char, 36)}`) % 97,
    0,
  ) === 1;

/** Puede llevar pegadas palabras de detrás: se prueba con cada largo. */
const hasIban = (found: string) => {
  const code = found.replace(/[\s.-]/gu, '').toUpperCase();
  return Array.from({ length: code.length - IBAN_MIN + 1 }, (_, i) => i + IBAN_MIN).some((length) =>
    isIban(code.slice(0, length)),
  );
};

/** El trozo del texto que lleva un dato de contacto, para poder decir cuál es. */
export function contactDetailIn(text: string): string | null {
  const iban = IBAN.exec(text);
  if (iban && hasIban(iban[0])) return iban[0].trim();
  const phone = PHONE.exec(text.replace(NOT_PHONES, (match) => 'x'.repeat(match.length)));
  if (phone) return text.slice(phone.index, phone.index + phone[0].length).trim();
  for (const pattern of [LINK, NETWORK_USER, USER]) {
    const found = pattern.exec(text);
    if (found) return found[0].trim();
  }
  return null;
}

export const hasContactDetails = (text: string): boolean => contactDetailIn(text) !== null;

/** El nombre que se ve en Citas: el de pila, si no es un usuario o un teléfono. */
export function datingName(displayName: string | null): string | null {
  const [first] = displayName?.trim().split(/\s+/u) ?? [];
  return first && !hasContactDetails(displayName ?? '') ? first : null;
}
