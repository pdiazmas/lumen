import { useIntlLocale } from './useIntlLocale';

/** «12,3 mil»: recuentos grandes en poco sitio, en el idioma de la app. */
export function useCompactNumber() {
  const locale = useIntlLocale();
  const format = new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  return (value: number) => format.format(value);
}
