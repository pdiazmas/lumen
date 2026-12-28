import { useFormatDate } from './useFormatDate';
import { useToday } from './useToday';

/** «27 dic» en una fila; con año solo si no es el actual. */
export function useShortDate() {
  const thisYear = useFormatDate({ day: 'numeric', month: 'short' });
  const otherYear = useFormatDate({ dateStyle: 'medium' });
  const year = useToday().getFullYear();
  return (iso: string) => (new Date(iso).getFullYear() === year ? thisYear : otherYear)(iso);
}
