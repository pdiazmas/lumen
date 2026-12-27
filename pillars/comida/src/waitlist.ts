import { LumenError, WAITLIST_MAX, type WaitlistEntry, type WaitlistJoin } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, gte, lt, not, notInArray, sql } from 'drizzle-orm';
import { lockAccount, type ComidaContext } from './context';
import { clockMinutes, clockText, localNow } from './localtime';
import type { ReservationService } from './reservations';
import type { RestaurantService } from './restaurants';
import { LISTED, restaurants, waitlist } from './schema';

/**
 * Lista de espera de una hora llena (COM-31). Apuntarse no guarda mesa: cuando alguien cancela,
 * la entrada pasa a «hay sitio» y quien llega antes a reservar se la queda.
 */
export class WaitlistService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly reservations: ReservationService,
    private readonly venues: RestaurantService,
  ) {}

  private async freeAt(entry: Omit<WaitlistJoin, 'restaurantId'>, restaurantId: string) {
    const { slots } = await this.reservations.availability(
      restaurantId,
      entry.date,
      entry.partySize,
    );
    return slots.find((slot) => slot.time === entry.time)?.free;
  }

  /** Las esperas de hoy en adelante, de la más cercana a la más lejana. */
  async list(ownerId: string): Promise<WaitlistEntry[]> {
    return (await this.current(ownerId)).shown.map(({ entry }) => entry);
  }

  /**
   * Las que ya tienen sitio y desde cuándo. La fecha se apunta la primera vez que se ve libre y se
   * olvida si se vuelve a llenar: el mismo hueco no avisa dos veces.
   */
  async openings(ownerId: string): Promise<{ entry: WaitlistEntry; since: Date }[]> {
    const now = this.ctx.clock.now();
    const { shown: entries } = await this.current(ownerId);
    const checked = await Promise.all(
      entries.map(async ({ entry, freeSince }) => {
        if (entry.free === (freeSince !== null)) return { entry, freeSince };
        // Dos lecturas a la vez (Inicio y los avisos) se quedan con la misma fecha: la primera.
        const [saved] = await this.ctx.db
          .update(waitlist)
          .set({
            freeSince: entry.free
              ? sql`coalesce(${waitlist.freeSince}, ${sql.param(now, waitlist.freeSince)})`
              : null,
          })
          .where(eq(waitlist.id, entry.id))
          .returning({ freeSince: waitlist.freeSince });
        return { entry, freeSince: saved?.freeSince ?? null };
      }),
    );
    return checked.flatMap(({ entry, freeSince }) =>
      entry.free && freeSince ? [{ entry, since: freeSince }] : [],
    );
  }

  /** Las que se enseñan y las que ya no se pueden pedir, aunque sigan guardadas. */
  private async current(ownerId: string) {
    const { day } = localNow(this.ctx.clock.now());
    const rows = await this.ctx.db
      .select({
        entry: waitlist,
        restaurantName: restaurants.name,
        listed: sql<boolean>`${LISTED}`,
      })
      .from(waitlist)
      .innerJoin(restaurants, eq(restaurants.id, waitlist.restaurantId))
      .where(and(eq(waitlist.ownerId, ownerId), gte(waitlist.day, day)))
      .orderBy(asc(waitlist.day), asc(waitlist.minutes));
    const entries = await Promise.all(
      rows.map(async ({ entry, restaurantName, listed }) => {
        if (!listed) return [];
        const when = {
          date: entry.day,
          time: clockText(entry.minutes),
          partySize: entry.partySize,
        };
        // Un restaurante que ha dejado de atender no estropea la lista de los demás.
        const free = await this.freeAt(when, entry.restaurantId).catch((error: unknown) => {
          if (error instanceof LumenError && error.code === 'NOT_FOUND') return undefined;
          throw error;
        });
        // Una hora que ya no se puede pedir (ha pasado) no se enseña.
        return free === undefined
          ? []
          : [
              {
                entry: {
                  id: entry.id,
                  restaurantId: entry.restaurantId,
                  restaurantName,
                  ...when,
                  free,
                },
                freeSince: entry.freeSince,
              },
            ];
      }),
    );
    const shown = entries.flat();
    const ids = new Set(shown.map(({ entry }) => entry.id));
    return { shown, hidden: rows.flatMap(({ entry }) => (ids.has(entry.id) ? [] : entry.id)) };
  }

  /**
   * Solo se espera una hora que existe, está llena y en la que el grupo cabría con el local vacío;
   * si hay sitio, se reserva directamente.
   */
  async join(ownerId: string, input: WaitlistJoin): Promise<WaitlistEntry[]> {
    const free = await this.freeAt(input, input.restaurantId);
    if (free === undefined) throw new LumenError('VALIDATION_FAILED');
    if (free) throw new LumenError('CONFLICT');
    const { seats } = await this.venues.row(input.restaurantId);
    if (input.partySize > seats) throw new LumenError('VALIDATION_FAILED');
    const createdAt = this.ctx.clock.now();
    const { day } = localNow(createdAt);
    const { hidden } = await this.current(ownerId);
    await this.ctx.db.transaction(async (tx) => {
      // Con la cuenta bloqueada, varias a la vez no se saltan el tope (R3B-09).
      await lockAccount(tx, ownerId);
      const waiting = await tx.$count(
        waitlist,
        and(
          eq(waitlist.ownerId, ownerId),
          gte(waitlist.day, day),
          // Una que ya no se enseña no se puede dejar: no ocupa sitio (R8B-04).
          notInArray(waitlist.id, hidden),
          // Apuntarse otra vez a la misma hora solo cambia cuántos son.
          not(
            and(
              eq(waitlist.restaurantId, input.restaurantId),
              eq(waitlist.day, input.date),
              eq(waitlist.minutes, clockMinutes(input.time)),
            )!,
          ),
        ),
      );
      if (waiting >= WAITLIST_MAX) throw new LumenError('RESERVATIONS_LIMIT');
      await tx
        .insert(waitlist)
        .values({
          id: uuidv7(createdAt.getTime()),
          ownerId,
          restaurantId: input.restaurantId,
          day: input.date,
          minutes: clockMinutes(input.time),
          partySize: input.partySize,
          createdAt,
        })
        .onConflictDoUpdate({
          target: [waitlist.ownerId, waitlist.restaurantId, waitlist.day, waitlist.minutes],
          set: { partySize: input.partySize },
        });
    });
    return this.list(ownerId);
  }

  async leave(ownerId: string, id: string): Promise<void> {
    const gone = await this.ctx.db
      .delete(waitlist)
      .where(and(eq(waitlist.id, id), eq(waitlist.ownerId, ownerId)))
      .returning({ id: waitlist.id });
    // La de otra persona no se distingue de una que no existe.
    if (!gone.length) throw new LumenError('NOT_FOUND');
  }

  /** Las de días que ya han pasado no esperan nada. */
  async purgePast(): Promise<void> {
    const { day } = localNow(this.ctx.clock.now());
    await this.ctx.db.delete(waitlist).where(lt(waitlist.day, day));
  }

  /** Baja de la cuenta: fuera todas sus esperas. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(waitlist).where(eq(waitlist.ownerId, ownerId));
  }
}
