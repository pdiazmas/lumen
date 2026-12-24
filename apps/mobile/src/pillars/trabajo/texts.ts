import type { ApplicationStatus, JobCard, JobQuery, Salary } from '@lumen/contracts';
import type { BadgeTone } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { useDayLabel } from '@/shell/calendarDay';

/** «19.500 € – 21.500 € brutos al año», o una sola cifra si la banda no tiene recorrido (TRA-33). */
export function useSalary() {
  const { t, i18n } = useTranslation();
  return (salary: Salary) => {
    // El año, en euros enteros; la hora, con céntimos solo si los hay: «11 €», «11,50 €».
    const cents =
      salary.period === 'hora' && (salary.minCents % 100 !== 0 || salary.maxCents % 100 !== 0);
    const format = new Intl.NumberFormat(i18n.language, {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: cents ? 2 : 0,
      maximumFractionDigits: cents ? 2 : 0,
    });
    const from = format.format(salary.minCents / 100);
    const amount =
      salary.minCents === salary.maxCents
        ? from
        : `${from} – ${format.format(salary.maxCents / 100)}`;
    return t(`trabajo.salary.${salary.period}`, { amount });
  };
}

/** «Can Segre · Lleida · Jornada completa». */
export function useJobSummary() {
  const { t } = useTranslation();
  return (job: JobCard) =>
    [
      job.company.name,
      t(`trabajo.province.${job.province}`),
      t(`trabajo.schedule.${job.schedule}`),
    ].join(' · ');
}

/** Una búsqueda guardada, en palabras: «sala · Hostelería · Lleida». */
export function useQuerySummary() {
  const { t } = useTranslation();
  const euros = useEuros();
  const dayLabel = useDayLabel();
  return (query: JobQuery) => {
    const parts = [
      query.q,
      query.category && t(`trabajo.category.${query.category}`),
      query.province && t(`trabajo.province.${query.province}`),
      query.schedule && t(`trabajo.schedule.${query.schedule}`),
      query.contract && t(`trabajo.contract.${query.contract}`),
      query.shiftDate && dayLabel(query.shiftDate),
      query.minSalaryCents && t('trabajo.minSalary', { amount: euros(query.minSalaryCents) }),
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : t('trabajo.allJobs');
  };
}

export const STATUS_TONE: Record<ApplicationStatus, BadgeTone> = {
  enviada: 'neutral',
  vista: 'neutral',
  'en-proceso': 'warning',
  finalista: 'success',
  descartada: 'danger',
};
