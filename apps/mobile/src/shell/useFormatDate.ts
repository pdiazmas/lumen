import { useTranslation } from 'react-i18next';
import { useIntlLocale } from './useIntlLocale';

/** Formatea fechas ISO en el idioma actual de la app. */
export function useFormatDate(options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  const format = new Intl.DateTimeFormat(useIntlLocale(), options);
  return (iso: string) => format.format(new Date(iso));
}

const UNITS = [
  ['year', 365 * 86_400],
  ['month', 30 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
] as const;

/**
 * «Hace 12 min», «hace 3 h»: tiempo relativo en el idioma de la app. Hermes no trae
 * Intl.RelativeTimeFormat, así que las unidades cortas salen de los textos de la app.
 */
export function useTimeAgo() {
  const { t } = useTranslation();
  return (iso: string, now = Date.now()) => {
    const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000);
    const match = UNITS.find(([, size]) => seconds >= size);
    if (!match) return t('time.justNow');
    const [unit, size] = match;
    const value = Math.floor(seconds / size);
    return t('time.ago', { value, unit: t(`time.unit.${unit}`, { count: value }) });
  };
}
