/**
 * Teléfonos, enlaces, cuentas bancarias y usuarios de otras redes en un texto que leen desconocidos.
 * En Citas no se admiten antes del match: es como empiezan casi todas las estafas (CIT-24).
 */
const PATTERNS = [
  // Nueve cifras o más, aunque vayan separadas por espacios, puntos o guiones.
  /(?:\d[\s.\-()]{0,2}){9,}/u,
  /https?:|www\.|\b[\p{L}\d-]+\.(?:app|cat|com|es|gg|info|io|link|ly|me|net|org|xyz)\b/iu,
  /\b[A-Z]{2}\d{2}(?:\s?[A-Z\d]){11,}/u,
  /(?:^|[\s:(])@[\p{L}\d._]{3,}/u,
];

export const hasContactDetails = (text: string): boolean =>
  PATTERNS.some((pattern) => pattern.test(text));
