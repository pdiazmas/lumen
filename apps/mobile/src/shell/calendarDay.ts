import { useTranslation } from 'react-i18next';
import { useFormatDate } from './useFormatDate';

const pad = (n: number) => String(n).padStart(2, '0');
/** El día del calendario del móvil, `AAAA-MM-DD`, tantos días después de hoy. */
export function dayFromToday(days: number, now = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const DAY_MS = 24 * 3_600_000;
const SHORT = { weekday: 'short', day: 'numeric', month: 'short' } as const;

/**
 * «Hoy», «Mañana», «Ayer», «mié, 24 dic» o, de otro año, «mié, 24 dic 2025» para un día `AAAA-MM-DD`.
 * Hoy es el del móvil salvo que se diga otro.
 */
export function useDayLabel() {
  const { t } = useTranslation();
  const date = useFormatDate(SHORT);
  const dated = useFormatDate({ ...SHORT, year: 'numeric' });
  return (day: string, today = dayFromToday(0)) => {
    const ahead = (Date.parse(day) - Date.parse(today)) / DAY_MS;
    if (ahead === 0) return t('common.today');
    if (ahead === -1) return t('center.yesterday');
    if (ahead === 1) return t('common.tomorrow');
    return (day.slice(0, 4) === today.slice(0, 4) ? date : dated)(`${day}T12:00:00`);
  };
}
