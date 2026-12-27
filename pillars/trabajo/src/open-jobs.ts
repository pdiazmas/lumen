import {
  JOB_OPEN_DAYS,
  isShiftOver,
  salaryFloorCents,
  workDay,
  type JobCard,
} from '@lumen/contracts';
import { and, gt, gte, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { jobs } from './schema';

type JobRow = typeof jobs.$inferSelect;

const DAY_MS = 24 * 3_600_000;
/** Con cuántos días se avisa al equipo de que un puesto va a dejar de verse. */
const NOTICE_DAYS = 14;
const openSince = (now: Date) => new Date(now.getTime() - JOB_OPEN_DAYS * DAY_MS);
/** Lo mínimo que hoy puede pagar un puesto a jornada completa; el turno se miró con el año de su día. */
const fullTimeFloor = (now: Date) =>
  salaryFloorCents({ schedule: 'completa', period: 'anual' }, workDay(now));

/** Cuándo dejó de verse un puesto que nadie renovó. */
export const staleAt = sql<Date>`(coalesce(${jobs.renewedAt}, ${jobs.publishedAt}) + make_interval(days => ${JOB_OPEN_DAYS}))`;

/** El turno no ha acabado; un puesto fijo no pasa. */
export const notPast = (now: Date): SQL =>
  or(
    isNull(jobs.shiftDay),
    and(
      gte(jobs.shiftDay, workDay(now)),
      or(
        isNull(jobs.shiftPlan),
        sql`(${jobs.shiftDay}::date + (${jobs.shiftPlan}->>'startsAt')::time) at time zone 'Europe/Madrid' + make_interval(hours => (${jobs.shiftPlan}->>'hours')::int) > ${now.toISOString()}::timestamptz`,
      ),
    ),
  )!;

/**
 * Ofertas en las que alguien se puede inscribir ahora: ni cerradas, ni retiradas, ni de un turno que
 * ya acabó, ni puestos que nadie renueva, ni por debajo del salario mínimo de este año.
 */
export const openAt = (now: Date): SQL =>
  and(
    isNull(jobs.closedAt),
    isNull(jobs.hiddenAt),
    notPast(now),
    or(
      isNotNull(jobs.shiftDay),
      and(
        gt(sql`coalesce(${jobs.renewedAt}, ${jobs.publishedAt})`, openSince(now)),
        or(ne(jobs.schedule, 'completa'), gte(jobs.salaryMinCents, fullTimeFloor(now))),
      ),
    ),
  )!;

const seenSince = (row: JobRow) => row.renewedAt ?? row.publishedAt;

/** Abierta y sin retirar, pero nadie la ha renovado a tiempo. */
export const isStale = (row: JobRow, now: Date): boolean =>
  !row.closedAt && !row.hiddenAt && !row.shiftDay && seenSince(row) <= openSince(now);

const isBelowMinimum = (row: JobRow, now: Date): boolean =>
  !row.shiftDay && row.schedule === 'completa' && row.salaryMinCents < fullTimeFloor(now);

/** Lo mismo que `openAt`, de una oferta ya leída. */
export const isOpenAt = (row: JobRow, now: Date): boolean =>
  !row.closedAt &&
  !row.hiddenAt &&
  !isStale(row, now) &&
  !isBelowMinimum(row, now) &&
  (!row.shiftDay || !isShiftOver(row.shiftDay, row.shiftPlan, now));

/** Por qué una oferta que la empresa no ha cerrado no se ve, o cuándo dejará de verse. */
export function visibility(
  row: JobRow,
  now: Date,
): Pick<JobCard, 'stale' | 'belowMinimum' | 'expiresOn'> {
  if (row.closedAt || row.hiddenAt || row.shiftDay) return {};
  if (isBelowMinimum(row, now)) return { belowMinimum: true };
  if (isStale(row, now)) return { stale: true };
  const last = new Date(seenSince(row).getTime() + JOB_OPEN_DAYS * DAY_MS);
  return last.getTime() - now.getTime() <= NOTICE_DAYS * DAY_MS ? { expiresOn: workDay(last) } : {};
}
