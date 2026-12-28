import {
  SKILL_MAX,
  isShiftOver,
  shiftEnd,
  type ApplicationStatus,
  type JobCard,
  type JobQuery,
  type Salary,
  type ShiftPlan,
} from '@lumen/contracts';
import type { BadgeTone } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { useDayLabel } from '@/shell/calendarDay';
import { useIntlLocale } from '@/shell/useIntlLocale';
import { workToday } from './today';

/** El día de un turno, dicho desde el reloj de las empresas y no desde el del móvil. */
export function useWorkDayLabel() {
  const dayLabel = useDayLabel();
  return (day: string) => dayLabel(day, workToday());
}

/** «19.500 € – 21.500 € brutos al año», o una sola cifra si la banda no tiene recorrido (TRA-33). */
export function useSalary() {
  const { t } = useTranslation();
  const locale = useIntlLocale();
  return (salary: Salary) => {
    // El año, en euros enteros; la hora, con céntimos solo si los hay: «11 €», «11,50 €».
    const cents =
      salary.period === 'hora' && (salary.minCents % 100 !== 0 || salary.maxCents % 100 !== 0);
    const format = new Intl.NumberFormat(locale, {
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

/** Qué le pasa a una oferta que no está abierta: retirada, en revisión o cerrada. */
export const jobStateKey = (
  job: Pick<
    JobCard,
    'shiftDate' | 'shiftPlan' | 'open' | 'removed' | 'underReview' | 'stale' | 'belowMinimum'
  >,
) => {
  if (job.removed) return 'trabajo.removed';
  if (job.underReview) return 'trabajo.underReview';
  if (job.open) return 'trabajo.openJob';
  if (job.belowMinimum) return 'trabajo.belowMinimum';
  if (job.stale) return 'trabajo.stale';
  // Nadie la cerró: el día del turno llegó.
  return isPast(job) ? 'trabajo.pastJob' : 'trabajo.closed';
};

const DAY_HOURS = 24;

/** «Responde en 5 horas»; a partir de dos días, en días. */
export function useResponds() {
  const { t } = useTranslation();
  return (hours: number) =>
    hours < 2 * DAY_HOURS
      ? t('trabajo.responds', { count: hours })
      : t('trabajo.respondsDays', { count: Math.round(hours / DAY_HOURS) });
}

/** «Can Segre · Lleida · Jornada completa». */
export function useJobSummary() {
  const { t } = useTranslation();
  return (job: JobCard) =>
    [
      job.company.name,
      t(`trabajo.province.${job.province}`),
      // Un turno suelto es siempre por horas, y su etiqueta ya dice que lo es.
      job.contract === 'turno' ? null : t(`trabajo.schedule.${job.schedule}`),
    ]
      .filter(Boolean)
      .join(' · ');
}

/** El turno ya acabó: no se edita ni se reabre, solo se repite. */
export const isPast = ({ shiftDate, shiftPlan }: Pick<JobCard, 'shiftDate' | 'shiftPlan'>) =>
  shiftDate !== null && isShiftOver(shiftDate, shiftPlan, new Date());

/** «20:00 – 01:00»: cuándo empieza y acaba un turno. */
export function useShiftHours() {
  const { t } = useTranslation();
  return (day: string, shift: Pick<ShiftPlan, 'startsAt' | 'hours'>) =>
    t('trabajo.shift.hours', { from: shift.startsAt, to: shiftEnd(day, shift) });
}

/** «mié, 24 dic · 20:00 – 01:00», o `null` si la oferta no es de un turno. */
export function useShiftWhen() {
  const dayLabel = useWorkDayLabel();
  const shiftHours = useShiftHours();
  return ({ shiftDate, shiftPlan }: JobCard) =>
    shiftDate &&
    [dayLabel(shiftDate), shiftPlan && shiftHours(shiftDate, shiftPlan)]
      .filter(Boolean)
      .join(' · ');
}

/** Una búsqueda guardada, en palabras: «sala · Hostelería · Lleida». */
export function useQuerySummary() {
  const { t } = useTranslation();
  const euros = useEuros();
  const dayLabel = useWorkDayLabel();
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

/** «sala, caja» → ['sala', 'caja']: sin repetidos ni huecos, en minúsculas como las guarda el servidor. */
export const parseSkills = (text: string) => [
  ...new Set(
    text
      .split(',')
      .map((skill) => skill.trim().toLowerCase())
      .filter(Boolean),
  ),
];

/** Por qué no valen las habilidades escritas, junto a su campo. */
export function useSkillsError() {
  const { t } = useTranslation();
  return (text: string, max: number) => {
    const skills = parseSkills(text);
    if (skills.some((skill) => skill.length > SKILL_MAX)) {
      return t('trabajo.skillTooLong', { max: SKILL_MAX });
    }
    if (skills.some((skill) => skill.length < 2)) return t('trabajo.skillTooShort');
    return skills.length > max ? t('trabajo.skillsTooMany', { max }) : undefined;
  };
}

export const STATUS_TONE: Record<ApplicationStatus, BadgeTone> = {
  enviada: 'neutral',
  vista: 'neutral',
  'en-proceso': 'warning',
  finalista: 'success',
  descartada: 'danger',
};
