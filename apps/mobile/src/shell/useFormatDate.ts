import { useTranslation } from 'react-i18next';

/** Formatea fechas ISO en el idioma actual de la app. */
export function useFormatDate(options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  const { i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language, options);
  return (iso: string) => format.format(new Date(iso));
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
];

/** «Hace 12 min», «hace 3 h»: tiempo relativo en el idioma de la app. */
export function useTimeAgo() {
  const { i18n } = useTranslation();
  const format = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto', style: 'short' });
  return (iso: string, now = Date.now()) => {
    const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000);
    const [unit, size] = UNITS.find(([, s]) => seconds >= s) ?? ['second', 1];
    return format.format(-Math.floor(seconds / size), unit);
  };
}
