import { useTranslation } from 'react-i18next';

/** Formatea fechas ISO en el idioma actual de la app. */
export function useFormatDate(options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  const { i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language, options);
  return (iso: string) => format.format(new Date(iso));
}
