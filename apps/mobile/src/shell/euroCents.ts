import { i18n } from './i18n';

/** Miles con punto y, si acaso, decimales con coma: «19.500», «1.250,50». */
const WITH_THOUSANDS = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/;
/** Como se escribe en inglés: «1,500», «1,250.50». */
const ENGLISH = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/;
/** Sin miles, con coma o punto para los decimales (el teclado en inglés pone punto): «11,50», «11.50». */
const PLAIN = /^\d+([.,]\d{1,2})?$/;

/**
 * Lo escrito en un campo de importe → céntimos enteros; `null` si no es un importe. Un punto seguido
 * de tres cifras es de miles («19.500» son diecinueve mil quinientos); seguido de una o dos, decimal.
 */
export function euroCents(text: string): number | null {
  const typed = text.trim();
  if (WITH_THOUSANDS.test(typed)) {
    return Math.round(Number(typed.replace(/\./g, '').replace(',', '.')) * 100);
  }
  // Solo con la app en inglés: en español «1,500» no son mil quinientos.
  if (i18n.language?.startsWith('en') && ENGLISH.test(typed)) {
    return Math.round(Number(typed.replace(/,/g, '')) * 100);
  }
  if (PLAIN.test(typed)) return Math.round(Number(typed.replace(',', '.')) * 100);
  return null;
}

/** Céntimos → lo que se escribiría en el campo: «1200» → «12», «1250» → «12,50». */
export function euroText(cents: number): string {
  const euros = Math.trunc(cents / 100);
  const rest = cents % 100;
  const mark = i18n.language?.startsWith('en') ? '.' : ',';
  return rest ? `${euros}${mark}${String(rest).padStart(2, '0')}` : String(euros);
}
