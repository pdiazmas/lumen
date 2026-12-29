import { z } from 'zod';
import { IsoDateTimeSchema } from './common';
import { PublicProfileSchema, UsernameSchema } from './identity';
import type { Pillar } from './pillars';

/** Compra hecha en la tienda del móvil (o simulada): el servidor la confirma con `StoreBilling`. */
export const PurchaseSchema = z
  .object({
    platform: z.enum(['ios', 'android', 'web']),
    receipt: z.string().min(1).max(4096),
  })
  .strict();
export type Purchase = z.infer<typeof PurchaseSchema>;

/**
 * Las compras son simuladas y solo van en la edición completa, que es de prueba. La pública no vende
 * nada (D-282): sin Banco no hay LUMEN Plus ni planes de Citas, y lo que daba Plus es para todos.
 */
export const sellsPlans = (pillars: readonly Pillar[]): boolean => pillars.includes('banco');

/** LUMEN Plus por niveles (NUC-21): ventajas de pago en todos los pilares. */
export const PlusTierSchema = z.enum(['gratis', 'plus', 'total']);
export type PlusTier = z.infer<typeof PlusTierSchema>;
export type PaidPlusTier = Exclude<PlusTier, 'gratis'>;

/** Precios que se enseñan, en céntimos al mes (m-nuc-plus). Total es un precio de muestra. */
export const PLUS_PRICE_CENTS: Record<PlusTier, number> = { gratis: 0, plus: 799, total: 1499 };
/** El primer mes es gratis, una sola vez por cuenta. */
export const PLUS_TRIAL_DAYS = 30;
export const PLUS_PERIOD_DAYS = 30;
export const PLUS_PRODUCTS: Record<PaidPlusTier, string> = {
  plus: 'lumen.plus.mensual',
  total: 'lumen.total.mensual',
};

/** El plan vigente de una persona, como lo ve soporte en su caso. */
export const StaffPlusSchema = z
  .object({
    tier: PlusTierSchema.exclude(['gratis']),
    /** Dentro del mes de prueba: no hay nada que devolver. */
    trial: z.boolean(),
    startedAt: IsoDateTimeSchema,
    /** Si ya la ha cancelado, hasta cuándo le dura. */
    endsAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type StaffPlus = z.infer<typeof StaffPlusSchema>;

export const PlusStatusSchema = z
  .object({
    tier: PlusTierSchema,
    /** En el mes de prueba: hasta `renewsAt` no se cobra nada. */
    trial: z.boolean(),
    /** Próxima renovación; `null` sin suscripción o si está cancelada. */
    renewsAt: IsoDateTimeSchema.nullable(),
    /** Si se canceló, hasta cuándo siguen las ventajas. */
    endsAt: IsoDateTimeSchema.nullable(),
    trialAvailable: z.boolean(),
  })
  .strict();
export type PlusStatus = z.infer<typeof PlusStatusSchema>;

export const PlusSubscribeSchema = z
  .object({ tier: z.enum(['plus', 'total']), purchase: PurchaseSchema })
  .strict();
export type PlusSubscribe = z.infer<typeof PlusSubscribeSchema>;

/**
 * Lo que se cobra hoy al contratar `to`: nada en la prueba, el mes entero si no hay periodo en
 * marcha y, al subir de nivel, la diferencia de precio por lo que queda de él. Bajar no devuelve nada.
 */
export function plusChangeCents(status: PlusStatus, to: PaidPlusTier, now: Date): number {
  const periodEnd = status.renewsAt ?? status.endsAt;
  if (!periodEnd) return status.trialAvailable ? 0 : PLUS_PRICE_CENTS[to];
  const difference = PLUS_PRICE_CENTS[to] - PLUS_PRICE_CENTS[status.tier];
  if (status.trial || difference <= 0) return 0;
  const left = (Date.parse(periodEnd) - now.getTime()) / (PLUS_PERIOD_DAYS * 86_400_000);
  return Math.round(difference * Math.min(1, Math.max(0, left)));
}

/** Invitaciones (TRV-13): 5 € para cada parte cuando la persona invitada se verifica. */
export const INVITE_REWARD_CENTS = 500;
/** Recompensas como mucho por persona, para que invitar no sea un negocio. */
export const INVITE_REWARD_MAX = 20;
/** Solo se puede usar una invitación en los primeros días de la cuenta. */
export const INVITE_WINDOW_DAYS = 7;

export const InvitationSchema = z
  .object({
    profile: PublicProfileSchema,
    status: z.enum(['pendiente', 'verificada']),
    /** Lo que te corresponde por esta invitación; 0 si aún no se ha verificado o pasa del máximo. */
    rewardCents: z.number().int().min(0),
    invitedAt: IsoDateTimeSchema,
  })
  .strict();
export type Invitation = z.infer<typeof InvitationSchema>;

export const InvitationsSchema = z
  .object({
    /** Tu código es tu usuario; sin usuario aún no puedes invitar. */
    code: z.string().nullable(),
    rewardCents: z.number().int(),
    invitations: z.array(InvitationSchema),
  })
  .strict();
export type Invitations = z.infer<typeof InvitationsSchema>;

export const InvitationAcceptSchema = z.object({ code: UsernameSchema }).strict();
export type InvitationAccept = z.infer<typeof InvitationAcceptSchema>;
