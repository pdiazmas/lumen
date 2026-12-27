import { IsoDateSchema } from '@lumen/contracts';

/**
 * Fechas y horas que se escriben solo con cifras: el teclado numérico no trae guiones ni dos
 * puntos (y así el sistema no los cambia por comillas o rayas), los pone el propio campo.
 */
const grouped = (text: string, sizes: readonly number[], separator: string) => {
  const digits = text.replace(/\D/g, '');
  const parts: string[] = [];
  let at = 0;
  for (const size of sizes) {
    if (at >= digits.length) break;
    parts.push(digits.slice(at, at + size));
    at += size;
  }
  return parts.join(separator);
};

/** «1230» → «12:30». */
export const maskTime = (text: string) => grouped(text, [2, 2], ':');

/** «09012027» → «09/01/2027». */
export const maskDay = (text: string) => grouped(text, [2, 2, 4], '/');

/** «09/01/2027» → «2027-01-09», o vacío mientras falten cifras. */
export function isoDay(masked: string): string {
  const [day = '', month = '', year = ''] = masked.split('/');
  return year.length === 4 ? `${year}-${month}-${day}` : '';
}

/** Si el día escrito existe: «2027-02-31» no. */
export const isRealDay = (iso: string) => IsoDateSchema.safeParse(iso).success;
