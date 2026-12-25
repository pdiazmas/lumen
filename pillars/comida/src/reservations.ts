import {
  LumenError,
  RESERVATION_DAYS_AHEAD,
  RESERVATION_SLOT_MINUTES,
  RESERVATION_TABLE_MINUTES,
  RESERVATIONS_ACTIVE_MAX,
  type Availability,
  type Reservation,
  type ReservationCreate,
  type ReservationUpdate,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, desc, eq, gte, isNull, ne, not } from 'drizzle-orm';
import type { ComidaContext, ComidaDb, ComidaTx as Tx } from './context';
import { DAY_MINUTES, addDays, clockMinutes, clockText, localNow } from './localtime';
import type { RestaurantRow, RestaurantService } from './restaurants';
import { reservations, restaurants, waitlist } from './schema';

type Row = typeof reservations.$inferSelect;
type When = Pick<ReservationUpdate, 'date' | 'time' | 'partySize'>;

/** Con cuánta antelación mínima se reserva para hoy. */
const NOTICE_MINUTES = 30;
/** La última mesa se da una hora antes del cierre. */
const LAST_SEATING_MINUTES = 60;
const RESERVATIONS_SHOWN = 50;

/** Horas de reserva de un día: desde que abre hasta una hora antes de cerrar, sin pasar de medianoche. */
function slotsOf(restaurant: RestaurantRow): number[] {
  const always = restaurant.opensAt === restaurant.closesAt;
  const from = always ? 12 * 60 : restaurant.opensAt;
  const closes =
    always || restaurant.closesAt < restaurant.opensAt ? DAY_MINUTES : restaurant.closesAt;
  const slots: number[] = [];
  const first = Math.ceil(from / RESERVATION_SLOT_MINUTES) * RESERVATION_SLOT_MINUTES;
  for (let m = first; m + LAST_SEATING_MINUTES <= closes; m += RESERVATION_SLOT_MINUTES)
    slots.push(m);
  return slots;
}

/** Reservas de mesa gratuitas, con confirmación inmediata según el aforo (COM-18, 31, 32). */
export class ReservationService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly restaurantService: RestaurantService,
  ) {}

  private view(row: Row, restaurant: { name: string; address: string }): Reservation {
    const { day, minutes } = localNow(this.ctx.clock.now());
    const past = row.day < day || (row.day === day && row.minutes < minutes);
    return {
      id: row.id,
      restaurantId: row.restaurantId,
      restaurantName: restaurant.name,
      address: restaurant.address,
      status: row.cancelledAt ? 'cancelada' : past ? 'pasada' : 'confirmada',
      discountPercent: row.discountPercent,
      date: row.day,
      time: clockText(row.minutes),
      partySize: row.partySize,
      occasion: row.occasion,
      notes: row.notes,
    };
  }

  /** Plazas ocupadas en cada hora de un día, sin contar la reserva que se está cambiando. */
  private async taken(db: ComidaDb | Tx, restaurantId: string, day: string, except?: string) {
    const rows = await db
      .select({ minutes: reservations.minutes, partySize: reservations.partySize })
      .from(reservations)
      .where(
        and(
          eq(reservations.restaurantId, restaurantId),
          eq(reservations.day, day),
          isNull(reservations.cancelledAt),
          except ? ne(reservations.id, except) : undefined,
        ),
      );
    return (slot: number) =>
      rows
        .filter((row) => Math.abs(row.minutes - slot) < RESERVATION_TABLE_MINUTES)
        .reduce((sum, row) => sum + row.partySize, 0);
  }

  /** Las horas que se pueden pedir ese día: ni pasadas ni más allá del plazo. */
  private bookable(restaurant: RestaurantRow, date: string): number[] {
    const { day, minutes } = localNow(this.ctx.clock.now());
    if (restaurant.seats === 0 || date < day || date > addDays(day, RESERVATION_DAYS_AHEAD))
      return [];
    const slots = slotsOf(restaurant);
    return date === day ? slots.filter((slot) => slot >= minutes + NOTICE_MINUTES) : slots;
  }

  async availability(restaurantId: string, date: string, party: number): Promise<Availability> {
    const restaurant = await this.restaurantService.venue(restaurantId);
    const taken = await this.taken(this.ctx.db, restaurantId, date);
    return {
      slots: this.bookable(restaurant, date).map((slot) => ({
        time: clockText(slot),
        free: taken(slot) + party <= restaurant.seats,
      })),
      discountPercent: restaurant.bookingDiscount,
    };
  }

  /** Comprueba, con el restaurante bloqueado, que la hora existe y que cabe el grupo. */
  private async hold(tx: Tx, restaurantId: string, when: When, except?: string) {
    const [restaurant] = await tx
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, restaurantId), restaurants.active))
      .for('update');
    if (!restaurant) throw new LumenError('NOT_FOUND');
    const slot = clockMinutes(when.time);
    if (!this.bookable(restaurant, when.date).includes(slot))
      throw new LumenError('VALIDATION_FAILED');
    const taken = await this.taken(tx, restaurantId, when.date, except);
    // Sin sitio a esa hora: quien reserva elige otra.
    if (taken(slot) + when.partySize > restaurant.seats) throw new LumenError('SLOT_FULL');
    return { minutes: slot, discountPercent: restaurant.bookingDiscount };
  }

  private async owned(ownerId: string, id: string): Promise<Row> {
    const [row] = await this.ctx.db
      .select()
      .from(reservations)
      .where(and(eq(reservations.id, id), eq(reservations.ownerId, ownerId)));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  private async one(ownerId: string, id: string): Promise<Reservation> {
    const row = await this.owned(ownerId, id);
    return this.view(row, await this.restaurantService.row(row.restaurantId));
  }

  async list(ownerId: string): Promise<Reservation[]> {
    const { day } = localNow(this.ctx.clock.now());
    const pending = and(isNull(reservations.cancelledAt), gte(reservations.day, day));
    const select = () =>
      this.ctx.db
        .select({ reservation: reservations, name: restaurants.name, address: restaurants.address })
        .from(reservations)
        .innerJoin(restaurants, eq(restaurants.id, reservations.restaurantId));
    // Primero las que están por venir, de la más cercana a la más lejana: nunca las desplazan las
    // pasadas ni las canceladas. El resto del hueco es el historial, de lo más nuevo a lo más viejo.
    const upcoming = await select()
      .where(and(eq(reservations.ownerId, ownerId), pending))
      .orderBy(asc(reservations.day), asc(reservations.minutes))
      .limit(RESERVATIONS_SHOWN);
    const history = await select()
      .where(and(eq(reservations.ownerId, ownerId), not(pending!)))
      .orderBy(desc(reservations.day), asc(reservations.minutes))
      .limit(RESERVATIONS_SHOWN - upcoming.length);
    return [...upcoming, ...history].map((row) => this.view(row.reservation, row));
  }

  async create(ownerId: string, input: ReservationCreate): Promise<Reservation> {
    const { day } = localNow(this.ctx.clock.now());
    const createdAt = this.ctx.clock.now();
    let id = uuidv7(createdAt.getTime());
    await this.restaurantService.venue(input.restaurantId);
    await this.ctx.db.transaction(async (tx) => {
      // Repetir la misma reserva (un reintento con mala red) devuelve la que ya hay: una sola mesa.
      // Se mira antes de comprobar el sitio (la suya ya lo ocupa) y otra vez con el local bloqueado,
      // por si las dos peticiones llegan a la vez.
      const repeated = async () => {
        const [same] = await tx
          .select({ id: reservations.id })
          .from(reservations)
          .where(
            and(
              eq(reservations.ownerId, ownerId),
              eq(reservations.restaurantId, input.restaurantId),
              eq(reservations.day, input.date),
              eq(reservations.minutes, clockMinutes(input.time)),
              // Solo es la misma si pide lo mismo: otra mesa a esa hora para más gente es otra reserva.
              eq(reservations.partySize, input.partySize),
              eq(reservations.occasion, input.occasion),
              eq(reservations.notes, input.notes),
              isNull(reservations.cancelledAt),
            ),
          );
        return same?.id;
      };
      const before = await repeated();
      if (before) {
        id = before;
        return;
      }
      const { minutes, discountPercent } = await this.hold(tx, input.restaurantId, input);
      const meanwhile = await repeated();
      if (meanwhile) {
        id = meanwhile;
        return;
      }
      const active = await tx
        .select({ id: reservations.id })
        .from(reservations)
        .where(
          and(
            eq(reservations.ownerId, ownerId),
            isNull(reservations.cancelledAt),
            gte(reservations.day, day),
          ),
        );
      if (active.length >= RESERVATIONS_ACTIVE_MAX) throw new LumenError('RESERVATIONS_LIMIT');
      await tx.insert(reservations).values({
        id,
        ownerId,
        restaurantId: input.restaurantId,
        day: input.date,
        minutes,
        partySize: input.partySize,
        occasion: input.occasion,
        notes: input.notes,
        discountPercent,
        createdAt,
      });
      // Con mesa ese día en ese local, ya no espera ninguna otra hora allí.
      await tx
        .delete(waitlist)
        .where(
          and(
            eq(waitlist.ownerId, ownerId),
            eq(waitlist.restaurantId, input.restaurantId),
            eq(waitlist.day, input.date),
          ),
        );
    });
    return this.one(ownerId, id);
  }

  /** Cambia día, hora, comensales o notas de una reserva que aún no ha pasado (COM-31). */
  async update(ownerId: string, id: string, input: ReservationUpdate): Promise<Reservation> {
    const current = await this.one(ownerId, id);
    if (current.status !== 'confirmada') throw new LumenError('CONFLICT');
    await this.restaurantService.venue(current.restaurantId);
    await this.ctx.db.transaction(async (tx) => {
      const { minutes } = await this.hold(tx, current.restaurantId, input, id);
      await tx
        .update(reservations)
        .set({
          day: input.date,
          minutes,
          partySize: input.partySize,
          occasion: input.occasion,
          notes: input.notes,
        })
        .where(eq(reservations.id, id));
    });
    return this.one(ownerId, id);
  }

  async cancel(ownerId: string, id: string): Promise<Reservation> {
    const current = await this.one(ownerId, id);
    if (current.status === 'pasada') throw new LumenError('CONFLICT');
    if (current.status === 'confirmada') {
      await this.ctx.db
        .update(reservations)
        .set({ cancelledAt: this.ctx.clock.now() })
        .where(eq(reservations.id, id));
    }
    return this.one(ownerId, id);
  }

  /** Baja de la cuenta: las reservas por venir se anulan y todas quedan sin notas. */
  async purge(ownerId: string): Promise<void> {
    const now = this.ctx.clock.now();
    const { day } = localNow(now);
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .update(reservations)
        .set({ cancelledAt: now })
        .where(
          and(
            eq(reservations.ownerId, ownerId),
            isNull(reservations.cancelledAt),
            gte(reservations.day, day),
          ),
        );
      await tx.update(reservations).set({ notes: '' }).where(eq(reservations.ownerId, ownerId));
    });
  }
}
