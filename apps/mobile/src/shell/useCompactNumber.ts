import { useTranslation } from 'react-i18next';

/** «12,3 mil»: recuentos grandes en poco sitio, en el idioma de la app. */
export function useCompactNumber() {
  const { i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  return (value: number) => format.format(value);
}
