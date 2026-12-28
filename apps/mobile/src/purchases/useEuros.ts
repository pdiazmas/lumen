import { useIntlLocale } from '@/shell/useIntlLocale';

/** Importes en euros con el formato del idioma de la app: «7,99 €». */
export function useEuros() {
  const format = new Intl.NumberFormat(useIntlLocale(), { style: 'currency', currency: 'EUR' });
  return (cents: number) => format.format(cents / 100);
}
