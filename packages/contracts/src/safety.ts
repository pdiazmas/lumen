import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, LocaleSchema } from './common';
import {
  DeviceInfoSchema,
  PasskeyLoginRequestSchema,
  SecondFactorPasswordSchema,
  UsernameSchema,
  VerificationSessionIdSchema,
} from './identity';

/** Bloqueo global (NUC-19): vale en todos los pilares a la vez. */
export const BlockRequestSchema = z.object({ accountId: IdSchema }).strict();
export type BlockRequest = z.infer<typeof BlockRequestSchema>;
export const BlockedAccountSchema = z
  .object({
    accountId: IdSchema,
    username: z.string().nullable(),
    displayName: z.string().nullable(),
    blockedAt: IsoDateTimeSchema,
  })
  .strict();
export type BlockedAccount = z.infer<typeof BlockedAccountSchema>;
export const BlockedAccountsResponseSchema = z
  .object({ blocked: z.array(BlockedAccountSchema) })
  .strict();

/** Avisos por pilar y generales (NUC-16). */
export const NOTIFICATION_TOPICS = [
  'social',
  'messages',
  'banco',
  'trabajo',
  'citas',
  'comida',
  'tienda',
] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];
const topicSwitches = Object.fromEntries(NOTIFICATION_TOPICS.map((t) => [t, z.boolean()]));
export const NotificationPrefsSchema = z
  .object({
    topics: z.object({
      ...(topicSwitches as Record<Exclude<NotificationTopic, 'tienda'>, z.ZodBoolean>),
      // Llegó después: lo que manda o tiene guardado una app de antes no lo lleva, y queda encendido.
      tienda: z.boolean().default(true),
    }),
    /** No molestar de 23:00 a 8:00. Los avisos de seguridad llegan siempre. */
    quietHours: z.boolean(),
    /** Mostrar el contenido del aviso con el móvil bloqueado. Desactivado por privacidad. */
    lockScreenContent: z.boolean(),
  })
  .strict();
/** El móvil que quiere avisos con la app cerrada. De momento, solo iPhone. */
export const PushTokenSchema = z
  .object({ token: z.string().regex(/^[0-9a-f]{64,200}$/), language: LocaleSchema })
  .strict();
export type PushToken = z.infer<typeof PushTokenSchema>;

export type NotificationPrefs = z.infer<typeof NotificationPrefsSchema>;
export const NOTIFICATION_DEFAULTS: NotificationPrefs = {
  topics: Object.fromEntries(NOTIFICATION_TOPICS.map((t) => [t, true])) as Record<
    NotificationTopic,
    boolean
  >,
  quietHours: false,
  lockScreenContent: false,
};

/** Reactivar una cuenta congelada: selfie nuevo y además passkey o contraseña de dos pasos (NUC-25). */
export const UnfreezeRequestSchema = z
  .object({
    verificationSessionId: VerificationSessionIdSchema,
    proof: z.discriminatedUnion('kind', [
      PasskeyLoginRequestSchema.pick({ challengeId: true, response: true }).extend({
        kind: z.literal('passkey'),
      }),
      z.object({ kind: z.literal('password'), password: SecondFactorPasswordSchema }).strict(),
    ]),
  })
  .strict();
export type UnfreezeRequest = z.infer<typeof UnfreezeRequestSchema>;

/** Recuperación con verificación de identidad y 24 horas de espera (NUC-14). */
export const RecoveryIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);
export const RecoveryStartRequestSchema = z.object({ username: UsernameSchema }).strict();
export const RecoveryStartResponseSchema = z
  .object({ recoveryId: RecoveryIdSchema, sessionId: VerificationSessionIdSchema })
  .strict();
export const RecoveryStatusSchema = z
  .object({
    status: z.enum(['rejected', 'waiting', 'ready', 'cancelled', 'completed']),
    /** Esperando sin fecha: una persona del equipo está mirando la comprobación. */
    readyAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type RecoveryStatus = z.infer<typeof RecoveryStatusSchema>;
/** El identificador va siempre en el cuerpo, nunca en la URL, para que no acabe en registros. */
export const RecoveryRequestSchema = z.object({ recoveryId: RecoveryIdSchema }).strict();
export const RecoveryVerifyRequestSchema = RecoveryRequestSchema.extend({
  /** Idioma del aviso al dueño. */
  language: LocaleSchema.optional(),
}).strict();
export const RecoveryFinishRequestSchema = RecoveryRequestSchema.extend({
  device: DeviceInfoSchema,
}).strict();
export const PendingRecoverySchema = z
  .object({
    pending: z.boolean(),
    readyAt: IsoDateTimeSchema.nullable(),
    /** Con un contacto cambiado hace poco solo la para soporte: la sesión podría ser robada. */
    canCancel: z.boolean().optional(),
  })
  .strict();
export type PendingRecovery = z.infer<typeof PendingRecoverySchema>;
export const RECOVERY_WAIT_SECONDS = 24 * 3600;
