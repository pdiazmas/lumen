import {
  EVENT_GUESTS_MAX,
  EVENTS_OPEN_MAX,
  LumenError,
  type EventAnswer,
  type EventCreate,
  type SocialEvent,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import { noneOf } from './queries';
import type { FollowService } from './follows';
import { eventContributions, eventGuests, events } from './schema';

type EventRow = typeof events.$inferSelect;

/** Un evento sigue en la lista un día después de empezar: la dirección y el bote aún hacen falta. */
const LISTED_AFTER_MS = 24 * 3600_000;

/**
 * Eventos con invitados y bote común (SOC-22). Solo los ven quien organiza y a quien se invita.
 * El bote es dinero que los invitados envían por la Cartera a quien organiza: aquí solo se anota
 * cuánto ha puesto cada cual, con el identificador del pago.
 */
export class EventService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
  ) {}

  /** Crear un evento. Solo se invita a quien te sigue: nadie recibe invitaciones de desconocidos. */
  async create(hostId: string, input: EventCreate): Promise<SocialEvent> {
    await this.ctx.identity.assertModeOn(hostId);
    const now = this.ctx.clock.now();
    const startsAt = new Date(input.startsAt);
    if (startsAt <= now) throw new LumenError('VALIDATION_FAILED');
    const guests = [...new Set(input.guests)];
    await this.assertInvitable(hostId, guests);
    const open = await this.ctx.db.$count(
      events,
      and(eq(events.hostId, hostId), isNull(events.cancelledAt), gt(events.startsAt, now)),
    );
    if (open >= EVENTS_OPEN_MAX) throw new LumenError('CONFLICT');
    const id = uuidv7(now.getTime());
    const { title, place, description, pot } = input;
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .insert(events)
        .values({ id, hostId, title, place, description, startsAt, pot, createdAt: now });
      await tx.insert(eventGuests).values(guests.map((accountId) => ({ eventId: id, accountId })));
    });
    return this.get(hostId, id);
  }

  /** Invitar a más gente a un evento ya creado, con las mismas reglas que al crearlo. */
  async invite(hostId: string, eventId: string, accountIds: string[]): Promise<SocialEvent> {
    const row = await this.open(hostId, eventId);
    if (row.hostId !== hostId) throw new LumenError('FORBIDDEN');
    if (row.removedAt) throw new LumenError('CONFLICT');
    await this.assertInvitable(hostId, accountIds);
    const invitedAt = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      // De una en una: dos tandas a la vez no pasan juntas del tope.
      await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('update');
      await tx
        .insert(eventGuests)
        .values(accountIds.map((accountId) => ({ eventId, accountId, invitedAt })))
        .onConflictDoNothing();
      const total = await tx.$count(eventGuests, eq(eventGuests.eventId, eventId));
      if (total > EVENT_GUESTS_MAX) throw new LumenError('VALIDATION_FAILED');
    });
    return this.get(hostId, eventId);
  }

  private async assertInvitable(hostId: string, accountIds: string[]): Promise<void> {
    for (const guestId of accountIds) {
      if (guestId === hostId) throw new LumenError('VALIDATION_FAILED');
      await this.follows.visible(hostId, guestId);
      if ((await this.follows.state(guestId, hostId)) !== 'following') {
        throw new LumenError('FORBIDDEN');
      }
    }
  }

  /** El evento, si quien mira organiza o está invitado; para el resto no existe. */
  private async visible(viewerId: string, eventId: string): Promise<EventRow> {
    const [row] = await this.ctx.db.select().from(events).where(eq(events.id, eventId));
    if (!row) throw new LumenError('NOT_FOUND');
    if (row.hostId === viewerId) return row;
    if (row.removedAt) throw new LumenError('NOT_FOUND');
    const invited = await this.ctx.db.$count(
      eventGuests,
      and(eq(eventGuests.eventId, eventId), eq(eventGuests.accountId, viewerId)),
    );
    if (!invited) throw new LumenError('NOT_FOUND');
    return row;
  }

  async get(viewerId: string, eventId: string): Promise<SocialEvent> {
    const [event] = await this.hydrate(viewerId, [await this.visible(viewerId, eventId)]);
    if (!event) throw new LumenError('NOT_FOUND');
    return event;
  }

  /** Mis eventos por venir o de hoy, los que organizo y a los que me invitan, del más cercano al más lejano. */
  async upcoming(viewerId: string): Promise<SocialEvent[]> {
    const invitedTo = this.ctx.db
      .select({ id: eventGuests.eventId })
      .from(eventGuests)
      .where(eq(eventGuests.accountId, viewerId));
    const rows = await this.ctx.db
      .select()
      .from(events)
      .where(
        and(
          gt(events.startsAt, new Date(this.ctx.clock.now().getTime() - LISTED_AFTER_MS)),
          or(
            eq(events.hostId, viewerId),
            and(inArray(events.id, invitedTo), isNull(events.removedAt)),
          ),
        ),
      )
      .orderBy(asc(events.startsAt));
    return this.hydrate(viewerId, rows);
  }

  private async hydrate(viewerId: string, rows: EventRow[]): Promise<SocialEvent[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const [guests, totals] = await Promise.all([
      // Dos invitadas bloqueadas entre sí no se ven, aunque compartan evento (NUC-19).
      this.ctx.db
        .select()
        .from(eventGuests)
        .where(and(inArray(eventGuests.eventId, ids), noneOf(eventGuests.accountId, unseen))),
      this.ctx.db
        .select({
          eventId: eventContributions.eventId,
          totalCents: sql<number>`sum(${eventContributions.amountCents})::int`,
          mineCents: sql<number>`coalesce(sum(${eventContributions.amountCents}) filter (where ${eventContributions.accountId} = ${viewerId}), 0)::int`,
        })
        .from(eventContributions)
        .where(inArray(eventContributions.eventId, ids))
        .groupBy(eventContributions.eventId),
    ]);
    const profiles = new Map(
      (
        await socialCards(
          this.ctx,
          [...new Set([...rows.map((row) => row.hostId), ...guests.map((g) => g.accountId)])],
          viewerId,
        )
      ).map((card) => [card.accountId, card]),
    );
    const potOf = new Map(totals.map(({ eventId, ...pot }) => [eventId, pot]));
    // Un evento cuya anfitriona ya no tiene cuenta activa no se enseña.
    return rows.flatMap((row) => {
      const host = profiles.get(row.hostId);
      if (!host) return [];
      const invited = guests.filter((guest) => guest.eventId === row.id);
      return [
        {
          id: row.id,
          title: row.title,
          place: row.place,
          startsAt: row.startsAt.toISOString(),
          description: row.description,
          host,
          hosting: row.hostId === viewerId,
          answer: invited.find((guest) => guest.accountId === viewerId)?.answer ?? null,
          guests: invited.flatMap((guest) => {
            const profile = profiles.get(guest.accountId);
            return profile ? [{ profile, answer: guest.answer }] : [];
          }),
          cancelled: row.cancelledAt !== null,
          pot: row.pot ? (potOf.get(row.id) ?? { totalCents: 0, mineCents: 0 }) : null,
        },
      ];
    });
  }

  /** Invitaciones a eventos por venir que la persona aún no ha contestado, para el centro de avisos. */
  async pendingInvitations(
    guestId: string,
  ): Promise<{ eventId: string; actorId: string; at: Date }[]> {
    const rows = await this.ctx.db
      .select({
        ...{ eventId: events.id, actorId: events.hostId },
        ...{ createdAt: events.createdAt, invitedAt: eventGuests.invitedAt },
      })
      .from(eventGuests)
      .innerJoin(events, eq(events.id, eventGuests.eventId))
      .where(
        and(
          eq(eventGuests.accountId, guestId),
          isNull(eventGuests.answer),
          isNull(events.cancelledAt),
          isNull(events.removedAt),
          gt(events.startsAt, this.ctx.clock.now()),
        ),
      );
    return rows.map(({ createdAt, invitedAt, ...row }) => ({ ...row, at: invitedAt ?? createdAt }));
  }

  /**
   * Eventos cancelados hace poco a los que la persona había dicho que iba o en cuyo bote puso
   * dinero, para el centro de avisos.
   */
  async cancelledFor(
    guestId: string,
    since: Date,
  ): Promise<{ eventId: string; actorId: string; at: Date }[]> {
    const paidInto = this.ctx.db
      .select({ id: eventContributions.eventId })
      .from(eventContributions)
      .where(eq(eventContributions.accountId, guestId));
    const rows = await this.ctx.db
      .select({ eventId: events.id, actorId: events.hostId, at: events.cancelledAt })
      .from(eventGuests)
      .innerJoin(events, eq(events.id, eventGuests.eventId))
      .where(
        and(
          eq(eventGuests.accountId, guestId),
          or(eq(eventGuests.answer, 'voy'), inArray(events.id, paidInto)),
          gt(events.cancelledAt, since),
          isNull(events.removedAt),
        ),
      );
    return rows.flatMap(({ at, ...row }) => (at ? [{ ...row, at }] : []));
  }

  /** Un evento al que aún se puede responder o aportar: ni cancelado ni pasado. */
  private async open(viewerId: string, eventId: string): Promise<EventRow> {
    const row = await this.visible(viewerId, eventId);
    // Quien organiza ya no tiene la cuenta activa: ni se le responde ni se le manda dinero (MED-02).
    if (!(await this.ctx.identity.profiles([row.hostId], viewerId)).length)
      throw new LumenError('NOT_FOUND');
    if (row.cancelledAt || row.startsAt <= this.ctx.clock.now()) throw new LumenError('CONFLICT');
    return row;
  }

  /** Responder a la invitación; se puede cambiar hasta que empiece. */
  async reply(guestId: string, eventId: string, answer: EventAnswer): Promise<SocialEvent> {
    const row = await this.open(guestId, eventId);
    if (row.hostId === guestId) throw new LumenError('CONFLICT');
    await this.ctx.db
      .update(eventGuests)
      .set({ answer, answeredAt: this.ctx.clock.now() })
      .where(and(eq(eventGuests.eventId, eventId), eq(eventGuests.accountId, guestId)));
    return this.get(guestId, eventId);
  }

  /** Quitarse de un evento: deja de verlo y quien organiza deja de verla en la lista. */
  async leave(guestId: string, eventId: string): Promise<void> {
    await this.ctx.db
      .delete(eventGuests)
      .where(and(eq(eventGuests.eventId, eventId), eq(eventGuests.accountId, guestId)));
  }

  /** Solo quien organiza cancela. Lo ya puesto en el bote lo devuelve ella desde su Cartera. */
  async cancel(hostId: string, eventId: string): Promise<void> {
    const row = await this.visible(hostId, eventId);
    if (row.hostId !== hostId) throw new LumenError('FORBIDDEN');
    await this.ctx.db
      .update(events)
      .set({ cancelledAt: this.ctx.clock.now() })
      .where(and(eq(events.id, eventId), isNull(events.cancelledAt)));
  }

  /**
   * A quién va una aportación al bote y con qué concepto. Solo aporta quien está invitado, a un
   * evento abierto y con bote. El pago lo hace la Cartera, fuera de Social. Si el pago ya está
   * hecho (`paid`) y solo falta anotarlo, da igual que el evento se haya cerrado entretanto.
   */
  async potTarget(guestId: string, eventId: string): Promise<{ hostId: string; title: string }> {
    const row = await this.open(guestId, eventId);
    if (!row.pot || row.hostId === guestId) throw new LumenError('CONFLICT');
    await this.follows.visible(guestId, row.hostId);
    return { hostId: row.hostId, title: row.title };
  }

  /** Anota una aportación ya pagada. Repetir el mismo pago no la cuenta dos veces. */
  async recordContribution(
    guestId: string,
    eventId: string,
    payment: { id: string; amountCents: number },
  ): Promise<SocialEvent> {
    await this.ctx.db
      .insert(eventContributions)
      .values({
        paymentId: payment.id,
        eventId,
        accountId: guestId,
        amountCents: payment.amountCents,
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing();
    return this.get(guestId, eventId);
  }

  /** Al bloquearse dos cuentas, dejan de estar invitadas a los eventos de la otra (NUC-19). */
  async removeBetween(a: string, b: string): Promise<void> {
    for (const [hostId, guestId] of [
      [a, b],
      [b, a],
    ] as const) {
      const hosted = this.ctx.db
        .select({ id: events.id })
        .from(events)
        .where(eq(events.hostId, hostId));
      await this.ctx.db
        .delete(eventGuests)
        .where(and(eq(eventGuests.accountId, guestId), inArray(eventGuests.eventId, hosted)));
    }
  }

  /**
   * Baja de la cuenta (NUC-24): fuera sus eventos y sus invitaciones. Lo que puso en un bote ajeno
   * ya lo cobró quien organiza: el total se queda, sin decir de quién era.
   */
  async purge(accountId: string): Promise<void> {
    await this.ctx.db
      .update(eventContributions)
      .set({ accountId: null })
      .where(eq(eventContributions.accountId, accountId));
    await this.ctx.db.delete(eventGuests).where(eq(eventGuests.accountId, accountId));
    await this.ctx.db.delete(events).where(eq(events.hostId, accountId));
  }
}
