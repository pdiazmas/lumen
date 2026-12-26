import { z } from 'zod';
import { CentsSchema, IdempotencyKeySchema } from './banco';
import { IdSchema, IsoDateTimeSchema } from './common';
import { PublicProfileSchema } from './identity';

/* ---------- Eventos con invitados y bote común (SOC-22) ---------- */

export const EVENT_TITLE_MAX = 80;
export const EVENT_PLACE_MAX = 80;
export const EVENT_DESCRIPTION_MAX = 500;
export const EVENT_GUESTS_MAX = 50;
/** Eventos que una persona puede tener abiertos a la vez como anfitriona. */
export const EVENTS_OPEN_MAX = 20;

export const EVENT_ANSWERS = ['voy', 'no-voy'] as const;
export const EventAnswerSchema = z.enum(EVENT_ANSWERS);
export type EventAnswer = z.infer<typeof EventAnswerSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);

export const EventCreateSchema = z
  .object({
    title: text(EVENT_TITLE_MAX),
    place: text(EVENT_PLACE_MAX),
    startsAt: IsoDateTimeSchema,
    description: z.string().trim().max(EVENT_DESCRIPTION_MAX),
    /** Solo se puede invitar a quien sigue a quien organiza. */
    guests: z.array(IdSchema).min(1).max(EVENT_GUESTS_MAX),
    /** Con bote, cada invitado puede poner dinero para los gastos; lo guarda quien organiza. */
    pot: z.boolean(),
  })
  .strict();
export type EventCreate = z.infer<typeof EventCreateSchema>;

/** Alguien del evento, con su foto de Social si tiene. */
const EventPersonSchema = PublicProfileSchema.extend({
  photo: IdSchema.nullable().optional(),
}).strict();

export const EventGuestSchema = z
  .object({ profile: EventPersonSchema, answer: EventAnswerSchema.nullable() })
  .strict();
export type EventGuest = z.infer<typeof EventGuestSchema>;

export const SocialEventSchema = z
  .object({
    id: IdSchema,
    title: z.string(),
    place: z.string(),
    startsAt: IsoDateTimeSchema,
    description: z.string(),
    host: EventPersonSchema,
    /** Quien mira es quien organiza. */
    hosting: z.boolean(),
    /** Mi respuesta; `null` si aún no he contestado o si organizo. */
    answer: EventAnswerSchema.nullable(),
    guests: z.array(EventGuestSchema),
    cancelled: z.boolean(),
    /** Bote común: lo reunido y lo que he puesto yo. `null` si el evento no tiene bote. */
    pot: z
      .object({ totalCents: z.number().int().min(0), mineCents: z.number().int().min(0) })
      .strict()
      .nullable(),
  })
  .strict();
export type SocialEvent = z.infer<typeof SocialEventSchema>;

export const EventListSchema = z.object({ events: z.array(SocialEventSchema) }).strict();
export type EventList = z.infer<typeof EventListSchema>;

/** Más gente para un evento que ya existe. */
export const EventInviteSchema = z.object({ guests: EventCreateSchema.shape.guests }).strict();
export type EventInvite = z.infer<typeof EventInviteSchema>;

export const EventReplySchema = z.object({ answer: EventAnswerSchema }).strict();
export type EventReply = z.infer<typeof EventReplySchema>;

export const EventContributionSchema = z
  .object({ amountCents: CentsSchema, idempotencyKey: IdempotencyKeySchema })
  .strict();
export type EventContribution = z.infer<typeof EventContributionSchema>;
