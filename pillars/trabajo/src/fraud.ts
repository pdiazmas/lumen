import { LumenError } from '@lumen/contracts';

/**
 * Señales de oferta fraudulenta (TRA-36): un empleo de verdad no pide dinero por adelantado ni
 * datos bancarios o documentos antes de contratar. La lista es corta a propósito: frena lo
 * evidente al publicar; lo demás llega por las denuncias.
 */
const FRAUD_SIGNALS = [
  /\b(pagas|pagar|abonas|abonar|ingresas|ingresar|transfieres|transferir|bizum)\b.{0,40}\b(curso|formaci[oó]n|material|uniforme|kit|reserva|tasa|gesti[oó]n|inscripci[oó]n)/i,
  /\b(cuota|tasa|fianza|dep[oó]sito)\s+de\s+(inscripci[oó]n|alta|reserva|entrada)/i,
  /\b(env[ií]a|manda|facilita|indica)\w*\b.{0,40}\b(iban|n[uú]mero de cuenta|tarjeta|pin|cvv|foto del dni|contrase[ñn]a)/i,
  /\b(whatsapp|telegram)\b.{0,30}\+?\d{9,}/i,
  /gana\w*\s+\d[\d.]*\s*(€|euros)\s+(al d[ií]a|diarios)\s+desde casa/i,
];

export const looksFraudulent = (text: string) => FRAUD_SIGNALS.some((signal) => signal.test(text));

/** Rechaza la oferta sin decir qué regla saltó, para no enseñar a esquivarla. */
export function assertLegitimate(...texts: string[]): void {
  if (texts.some(looksFraudulent)) throw new LumenError('FORBIDDEN');
}
