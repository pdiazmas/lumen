import { and, eq, inArray, ne } from 'drizzle-orm';
import type { TrabajoDb } from './context';
import { signed } from './contract-state';
import { contracts } from './schema';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const shiftedDay = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** Lo que dice cuándo es un turno. Las horas firmadas mandan sobre las de la oferta. */
type Shift = Pick<typeof contracts.$inferSelect, 'startsOn' | 'shiftPlan' | 'hours'>;

/** De qué momento a cuál va un turno, en la hora del reloj de la pared; sin horario no se sabe. */
function spanOf({ startsOn, shiftPlan, hours }: Shift) {
  if (!shiftPlan) return null;
  const from = Date.parse(`${startsOn}T${shiftPlan.startsAt}:00Z`);
  return { from, to: from + (hours ?? shiftPlan.hours) * 60 * MINUTE_MS };
}

/** Si la persona ya tiene firmado otro turno que se pisa con este. */
export async function clashes(
  db: TrabajoDb,
  workerId: string,
  shift: Shift,
  /** El contrato de este mismo turno, que no choca consigo. */
  ownId?: string,
): Promise<boolean> {
  const wanted = spanOf(shift);
  if (!wanted) return false;
  // Un turno de la víspera puede acabar ya de madrugada.
  const nearby = [-1, 0, 1].map((days) => shiftedDay(shift.startsOn, days));
  const others = await db
    .select()
    .from(contracts)
    .where(
      and(
        eq(contracts.workerId, workerId),
        ownId ? ne(contracts.id, ownId) : undefined,
        signed,
        inArray(contracts.startsOn, nearby),
      ),
    );
  return others.some((other) => {
    const taken = spanOf(other);
    return taken && wanted.from < taken.to && taken.from < wanted.to;
  });
}
