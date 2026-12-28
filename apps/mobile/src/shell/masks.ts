import { IsoDateSchema } from '@lumen/contracts';

/**
 * Fechas y horas que se escriben solo con cifras: el teclado numérico no trae guiones ni dos
 * puntos (y así el sistema no los cambia por comillas o rayas), los pone el propio campo.
 */
const grouped = (digits: string, sizes: readonly number[], separator: string) => {
  const parts: string[] = [];
  let at = 0;
  for (const size of sizes) {
    if (at >= digits.length) break;
    parts.push(digits.slice(at, at + size));
    at += size;
  }
  return parts.join(separator);
};

/** Quien pone el separador tras una sola cifra la ha terminado: «8:» es «08». */
const padded = (text: string) =>
  text.replace(/(^|\D)(\d)(?=\D)/g, (_, before: string, digit: string) => `${before}0${digit}`);

const digitsOf = (text: string) => padded(text).replace(/\D/g, '');

/** Un cero delante si esa cifra no puede empezar un par: ninguna hora empieza por 9. */
const lead = (digits: string, at: number, top: number) =>
  Number(digits[at] ?? 0) > top ? `${digits.slice(0, at)}0${digits.slice(at)}` : digits;

/** «1230» → «12:30»; «930» → «09:30». */
export const maskTime = (text: string) => grouped(lead(digitsOf(text), 0, 2), [2, 2], ':');

/** Al salir del campo: «09» es «09:00», y a las «24:00» el reloj marca «00:00». */
export const endTime = (masked: string) =>
  (/^\d{2}$/.test(masked) ? `${masked}:00` : masked).replace('24:00', '00:00');

/** «09012027» → «09/01/2027»; «3/1/2027», también. */
export const maskDay = (text: string) =>
  grouped(lead(lead(digitsOf(text), 0, 3), 2, 1), [2, 2, 4], '/');

/** «09/01/2027» → «2027-01-09», o vacío mientras falten cifras. */
export function isoDay(masked: string): string {
  const [day = '', month = '', year = ''] = masked.split('/');
  return year.length === 4 ? `${year}-${month}-${day}` : '';
}

/** Si el día escrito existe: «2027-02-31» no. */
export const isRealDay = (iso: string) => IsoDateSchema.safeParse(iso).success;
