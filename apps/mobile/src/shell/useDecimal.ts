import { useIntlLocale } from './useIntlLocale';

/** Una media de valoraciones con su decimal en el formato del idioma: «4,5». */
export function useDecimal() {
  const { format } = new Intl.NumberFormat(useIntlLocale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return format;
}
