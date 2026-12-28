import {
  LumenError,
  NO_SHOW_HOURS,
  PARTY_MAX,
  PARTY_VERIFIED_FROM,
  RESERVATION_DAYS_AHEAD,
  RESERVATION_SLOT_MINUTES,
  RESERVATION_TABLE_MINUTES,
  RESERVATIONS_ACTIVE_MAX,
  RESERVATIONS_DROPPED_MAX,
  RESERVATIONS_PER_DAY,
  type Availability,
  type Reservation,
  type ReservationCreate,
  type ReservationUpdate,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, desc, eq, gt, gte, isNull, lt, ne, not, or, sql } from 'drizzle-orm';
import { lockAccount, type ComidaContext, type ComidaDb, type ComidaTx as Tx } from './context';
import {
  NOTES_KEPT_DAYS,
  DAY_MINUTES,
  HOUR_MS,
  addDays,
  clockMinutes,
  clockText,
  localNow,
  type LocalNow,
} from './localtime';
import type { RestaurantRow, RestaurantService } from './restaurants';
import { LISTED, reservations, restaurants, waitlist } from './schema';

type Row = typeof reservations.$inferSelect;
type When = Pick<ReservationUpdate, 'date' | 'time' | 'partySize'>;

/** Con cuánta antelación mínima se reserva para hoy. */
const NOTICE_MINUTES = 30;
/** La última mesa se da una hora antes del cierre. */
const LAST_SEATING_MINUTES = 60;
const RESERVATIONS_SHOWN = 50;

/** Horas de reserva de un día: desde que abre hasta una hora antes de cerrar, sin pasar de medianoche. */
function slotsOf({ opensAt, closesAt }: RestaurantRow): number[] {
  const always = opensAt === closesAt;
  const from = always ? 12 * 60 : opensAt;
  // Quien cierra de madrugada sigue dando mesa hasta medianoche.
  const closes = closesAt < opensAt ? closesAt + DAY_MINUTES : closesAt;
  const slots: number[] = [];
  const first = Math.ceil(from / RESERVATION_SLOT_MINUTES) * RESERVATION_SLOT_MINUTES;
  const until = always ? DAY_MINUTES : Math.min(DAY_MINUTES, closes - LAST_SEATING_MINUTES + 1);
  for (let m = first; m < until; m += RESERVATION_SLOT_MINUTES) slots.push(m);
  return slots;
}

/** Desde ahora: ni los días pasados ni las horas de hoy que ya han pasado. */
export const upcomingFrom = ({ day, minutes }: LocalNow) =>
  or(gt(reservations.day, day), and(eq(reservations.day, day), gte(reservations.minutes, minutes)));

export const isUpcoming = (row: Pick<Row, 'day' | 'minutes'>, now: LocalNow) =>
  row.day > now.day || (row.day === now.day && row.minutes >= now.minutes);

/** Reservas de mesa gratuitas, con confirmación inmediata según el aforo (COM-18, 31, 32). */
export class ReservationService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly restaurantService: RestaurantService,
  ) {}

  private view(row: Row, restaurant: { name: string; address: string }): Reservation {
    const past = !isUpcoming(row, localNow(this.ctx.clock.now()));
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
      ...(row.byVenue ? { byVenue: true as const } : {}),
      ...(row.noShow ? { noShow: true as const } : {}),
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
    const seatedAt = (minutes: number) =>
      rows
        .filter(
          (row) => row.minutes <= minutes && minutes < row.minutes + RESERVATION_TABLE_MINUTES,
        )
        .reduce((sum, row) => sum + row.partySize, 0);
    // Lo más lleno que está el comedor mientras dura la mesa. La gente solo aumenta cuando empieza
    // otra: dos mesas que no llegan a coincidir no se suman (R3B-02).
    return (slot: number) =>
      Math.max(
        ...[slot, ...rows.map((row) => row.minutes)]
          .filter((minutes) => minutes >= slot && minutes < slot + RESERVATION_TABLE_MINUTES)
          .map(seatedAt),
      );
  }

  /** Las horas que se pueden pedir ese día: ni pasadas ni más allá del plazo. */
  private bookable(restaurant: RestaurantRow, date: string): number[] {
    const { day, minutes } = localNow(this.ctx.clock.now());
    if (restaurant.seats === 0 || date < day || date > addDays(day, RESERVATION_DAYS_AHEAD))
      return [];
    const slots = slotsOf(restaurant);
    return date === day ? slots.filter((slot) => slot >= minutes + NOTICE_MINUTES) : slots;
  }

  /** Con `except`, una reserva que se está cambiando, sus plazas cuentan como libres. */
  async availability(
    restaurantId: string,
    date: string,
    party: number,
    except?: { ownerId: string; reservationId: string },
  ): Promise<Availability> {
    const restaurant = await this.restaurantService.venue(restaurantId);
    // Solo vale la propia: con la de otra persona se vería cuántas plazas ocupa.
    if (except) await this.owned(except.ownerId, except.reservationId);
    const taken = await this.taken(this.ctx.db, restaurantId, date, except?.reservationId);
    return {
      slots: this.bookable(restaurant, date).map((slot) => ({
        time: clockText(slot),
        free: taken(slot) + party <= restaurant.seats,
      })),
      discountPercent: restaurant.bookingDiscount,
      seats: restaurant.seats,
      restaurantName: restaurant.name,
    };
  }

  /** Comprueba, con el restaurante bloqueado, que la hora existe y que cabe el grupo. */
  private async hold(tx: Tx, restaurantId: string, when: When, except?: string) {
    const [restaurant] = await tx
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, restaurantId), LISTED))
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

  private joined() {
    return this.ctx.db
      .select({ reservation: reservations, name: restaurants.name, address: restaurants.address })
      .from(reservations)
      .innerJoin(restaurants, eq(restaurants.id, reservations.restaurantId));
  }

  private async one(ownerId: string, id: string): Promise<Reservation> {
    // El local puede haber cerrado: la reserva se sigue viendo y se puede cancelar.
    const [row] = await this.joined()
      .where(and(eq(reservations.id, id), eq(reservations.ownerId, ownerId)))
      .limit(1);
    if (!row) throw new LumenError('NOT_FOUND');
    return this.view(row.reservation, row);
  }

  async list(ownerId: string, limit = RESERVATIONS_SHOWN): Promise<Reservation[]> {
    const pending = and(
      isNull(reservations.cancelledAt),
      upcomingFrom(localNow(this.ctx.clock.now())),
    );
    // Primero las que están por venir, de la más cercana a la más lejana: nunca las desplazan las
    // pasadas ni las canceladas. El resto del hueco es el historial, de lo más nuevo a lo más viejo.
    const upcoming = await this.joined()
      .where(and(eq(reservations.ownerId, ownerId), pending))
      .orderBy(asc(reservations.day), asc(reservations.minutes))
      .limit(limit);
    const history = await this.joined()
      .where(and(eq(reservations.ownerId, ownerId), not(pending!)))
      .orderBy(desc(reservations.day), asc(reservations.minutes))
      .limit(limit - upcoming.length);
    return [...upcoming, ...history].map((row) => this.view(row.reservation, row));
  }

  /**
   * Una persona puede guardar dos mesas a la vez en un local, pero entre todas no pasan de lo que
   * cabe en una reserva: si no, una sola cuenta llenaría el comedor.
   */
  private async assertShare(
    tx: Tx,
    ownerId: string,
    when: { restaurantId: string; date: string; minutes: number; partySize: number },
    except?: string,
  ): Promise<void> {
    const [held] = await tx
      .select({ people: sql<number>`coalesce(sum(${reservations.partySize}), 0)::int` })
      .from(reservations)
      .where(
        and(
          eq(reservations.ownerId, ownerId),
          eq(reservations.restaurantId, when.restaurantId),
          eq(reservations.day, when.date),
          gt(reservations.minutes, when.minutes - RESERVATION_TABLE_MINUTES),
          lt(reservations.minutes, when.minutes + RESERVATION_TABLE_MINUTES),
          isNull(reservations.cancelledAt),
          except ? ne(reservations.id, except) : undefined,
        ),
      );
    if ((held?.people ?? 0) + when.partySize > PARTY_MAX) throw new LumenError('CONFLICT');
  }

  /** Con mesa ese día en ese local, ya no espera ninguna otra hora allí. */
  private async stopWaiting(tx: Tx, ownerId: string, restaurantId: string, day: string) {
    await tx
      .delete(waitlist)
      .where(
        and(
          eq(waitlist.ownerId, ownerId),
          eq(waitlist.restaurantId, restaurantId),
          eq(waitlist.day, day),
        ),
      );
  }

  /**
   * Pocas mesas por persona, local y día, y ninguna más si el local ya le ha cancelado una: si no,
   * una cuenta llenaría el comedor y lo volvería a llenar cada vez que se la quitan. Tampoco se puede
   * soltar y coger la misma una y otra vez: cada vuelta avisa de un sitio a quien espera (R4A-08).
   */
  private async assertWelcome(tx: Tx, ownerId: string, restaurantId: string, day: string) {
    const [row] = await tx
      .select({
        held: count(sql`case when ${reservations.cancelledAt} is null then 1 end`),
        refused: count(sql`case when ${reservations.byVenue} then 1 end`),
        dropped: count(
          sql`case when ${reservations.cancelledAt} is not null and not ${reservations.byVenue} then 1 end`,
        ),
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.ownerId, ownerId),
          eq(reservations.restaurantId, restaurantId),
          eq(reservations.day, day),
        ),
      );
    if (row!.refused || row!.held >= RESERVATIONS_PER_DAY) throw new LumenError('CONFLICT');
    if (row!.dropped >= RESERVATIONS_DROPPED_MAX) throw new LumenError('LIMIT_REACHED');
  }

  /** Un grupo grande vacía media sala si no viene: tiene que saberse quién lo pide (NUC-06). */
  private async assertKnown(ownerId: string, partySize: number): Promise<void> {
    if (partySize >= PARTY_VERIFIED_FROM && !(await this.ctx.isVerified(ownerId)))
      throw new LumenError('FORBIDDEN');
  }

  async create(ownerId: string, input: ReservationCreate): Promise<Reservation> {
    const createdAt = this.ctx.clock.now();
    await this.assertKnown(ownerId, input.partySize);
    await this.restaurantService.venue(input.restaurantId);
    const id = await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      // Repetir la misma reserva (un reintento con mala red) devuelve la que ya hay: una sola mesa.
      const [same] = await tx
        .select({ id: reservations.id })
        .from(reservations)
        .where(
          and(
            eq(reservations.ownerId, ownerId),
            eq(reservations.restaurantId, input.restaurantId),
            eq(reservations.day, input.date),
            eq(reservations.minutes, clockMinutes(input.time)),
            eq(reservations.partySize, input.partySize),
            eq(reservations.occasion, input.occasion),
            eq(reservations.notes, input.notes),
            isNull(reservations.cancelledAt),
          ),
        );
      if (same) return same.id;
      const { minutes, discountPercent } = await this.hold(tx, input.restaurantId, input);
      await this.assertShare(tx, ownerId, { ...input, minutes });
      await this.assertWelcome(tx, ownerId, input.restaurantId, input.date);
      const active = await tx.$count(
        reservations,
        and(
          eq(reservations.ownerId, ownerId),
          isNull(reservations.cancelledAt),
          upcomingFrom(localNow(createdAt)),
        ),
      );
      if (active >= RESERVATIONS_ACTIVE_MAX) throw new LumenError('RESERVATIONS_LIMIT');
      const made = uuidv7(createdAt.getTime());
      await tx.insert(reservations).values({
        id: made,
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
      await this.stopWaiting(tx, ownerId, input.restaurantId, input.date);
      return made;
    });
    return this.one(ownerId, id);
  }

  /** Cambia día, hora, comensales o notas de una reserva que aún no ha pasado (COM-31). */
  async update(ownerId: string, id: string, input: ReservationUpdate): Promise<Reservation> {
    const { restaurantId } = await this.owned(ownerId, id);
    await this.restaurantService.venue(restaurantId);
    await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      // Antes que la reserva, como quien cierra el local: al revés se esperarían el uno al otro (R5B-03).
      await tx
        .select({ id: restaurants.id })
        .from(restaurants)
        .where(eq(restaurants.id, restaurantId))
        .for('update');
      // Se lee con la cuenta bloqueada: otro cambio a la vez puede haberla movido de hora.
      const [current] = await tx
        .select()
        .from(reservations)
        .where(and(eq(reservations.id, id), eq(reservations.ownerId, ownerId)))
        .for('update');
      if (!current) throw new LumenError('NOT_FOUND');
      const past = !isUpcoming(current, localNow(this.ctx.clock.now()));
      if (current.cancelledAt || past) throw new LumenError('CONFLICT');
      // Cambiar solo las notas o venir menos gente no pide sitio nuevo: vale aunque el local haya
      // cambiado el horario o las plazas desde que se reservó.
      const fits =
        input.date === current.day &&
        clockMinutes(input.time) === current.minutes &&
        input.partySize <= current.partySize;
      // Un sitio nuevo se lleva el descuento de ahora, como quien reserva por primera vez.
      let { discountPercent } = current;
      if (!fits) {
        await this.assertKnown(ownerId, input.partySize);
        const held = await this.hold(tx, restaurantId, input, id);
        discountPercent = held.discountPercent;
        await this.assertShare(tx, ownerId, { ...input, restaurantId, minutes: held.minutes }, id);
        if (input.date !== current.day) {
          await this.assertWelcome(tx, ownerId, restaurantId, input.date);
        }
        await this.stopWaiting(tx, ownerId, restaurantId, input.date);
      }
      const changed = await tx
        .update(reservations)
        .set({
          day: input.date,
          minutes: clockMinutes(input.time),
          partySize: input.partySize,
          occasion: input.occasion,
          notes: input.notes,
          discountPercent,
        })
        .where(and(eq(reservations.id, id), isNull(reservations.cancelledAt)))
        .returning({ id: reservations.id });
      // El restaurante la ha cancelado mientras se cambiaba.
      if (!changed.length) throw new LumenError('CONFLICT');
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
        .where(and(eq(reservations.id, id), isNull(reservations.cancelledAt)));
    }
    return this.one(ownerId, id);
  }

  /** El restaurante anula las reservas que vienen: una o, si cierra, todas. */
  async cancelByVenue(
    restaurantId: string,
    id?: string,
    db: ComidaDb | Tx = this.ctx.db,
  ): Promise<number> {
    const now = this.ctx.clock.now();
    const gone = await db
      .update(reservations)
      .set({ cancelledAt: now, byVenue: true })
      .where(
        and(
          eq(reservations.restaurantId, restaurantId),
          id ? eq(reservations.id, id) : undefined,
          isNull(reservations.cancelledAt),
          upcomingFrom(localNow(now)),
        ),
      )
      .returning({ id: reservations.id });
    return gone.length;
  }

  /** Las mesas de un local que han empezado hace poco: de ellas se puede decir si vinieron. */
  recentlyStarted(restaurantId: string) {
    const now = this.ctx.clock.now();
    const since = localNow(new Date(now.getTime() - NO_SHOW_HOURS * HOUR_MS));
    return and(
      eq(reservations.restaurantId, restaurantId),
      isNull(reservations.cancelledAt),
      upcomingFrom(since),
      not(upcomingFrom(localNow(now))!),
    );
  }

  /** El restaurante dice si se presentaron. Sin ir no se reseña (COM-06). */
  async setAttendance(restaurantId: string, id: string, came: boolean): Promise<void> {
    const marked = await this.ctx.db
      .update(reservations)
      .set({ noShow: !came })
      .where(and(eq(reservations.id, id), this.recentlyStarted(restaurantId)))
      .returning({ id: reservations.id });
    if (!marked.length) throw new LumenError('CONFLICT');
  }

  /** Moderación ha cerrado la cuenta de quien reservó: no va a venir. */
  async cancelByLumen(ownerId: string): Promise<void> {
    const now = this.ctx.clock.now();
    await this.ctx.db
      .update(reservations)
      .set({ cancelledAt: now, byLumen: true })
      .where(
        and(
          eq(reservations.ownerId, ownerId),
          isNull(reservations.cancelledAt),
          upcomingFrom(localNow(now)),
        ),
      );
  }

  /** Las notas de mesas ya pasadas, que suelen hablar de alergias: no hacen falta más (R3B-03). */
  async purgeNotes(): Promise<void> {
    const { day } = localNow(this.ctx.clock.now());
    await this.ctx.db
      .update(reservations)
      .set({ notes: '' })
      .where(and(lt(reservations.day, addDays(day, -NOTES_KEPT_DAYS)), ne(reservations.notes, '')));
  }

  /** Baja de la cuenta: no movieron dinero, así que no queda ninguna; las mesas por venir se liberan. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(reservations).where(eq(reservations.ownerId, ownerId));
  }
}
