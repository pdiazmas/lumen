import { useTranslation } from 'react-i18next';
import { useFormatDate } from './useFormatDate';

const pad = (n: number) => String(n).padStart(2, '0');
/** El día del calendario del móvil, `AAAA-MM-DD`, tantos días después de hoy. */
export function dayFromToday(days: number, now = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** «Hoy», «Mañana», «Ayer» o «mié, 24 dic» para un día `AAAA-MM-DD`. */
export function useDayLabel() {
  const { t } = useTranslation();
  const date = useFormatDate({ weekday: 'short', day: 'numeric', month: 'short' });
  return (day: string) => {
    if (day === dayFromToday(0)) return t('common.today');
    if (day === dayFromToday(-1)) return t('center.yesterday');
    if (day === dayFromToday(1)) return t('common.tomorrow');
    return date(`${day}T12:00:00`);
  };
}
