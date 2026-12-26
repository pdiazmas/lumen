import { useTranslation } from 'react-i18next';
import { dayOf } from './days';
import { useFormatDate } from './useFormatDate';
import { useToday } from './useToday';

/** Nombre de un día pasado: «Hoy», «Ayer», «lunes, 21 de diciembre»; con año si no es el actual. */
export function useDayName() {
  const { t } = useTranslation();
  const long = { weekday: 'long', day: 'numeric', month: 'long' } as const;
  const thisYear = useFormatDate(long);
  const otherYear = useFormatDate({ ...long, year: 'numeric' });
  const now = useToday();
  return (iso: string) => {
    const day = dayOf(iso, now);
    if (day !== 'earlier') return t(`center.${day}`);
    return new Date(iso).getFullYear() === now.getFullYear() ? thisYear(iso) : otherYear(iso);
  };
}
