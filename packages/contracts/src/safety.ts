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
    /** Que los avisos digan quién escribe y qué, donde el móvil puede descifrarlos (D-299). */
    lockScreenContent: z.boolean(),
  })
  .strict();
/**
 * Quien reparte los avisos de cada navegador. El servidor manda ahí: aceptar otra dirección dejaría
 * que cualquiera lo hiciera llamar a donde quisiese.
 */
const WEB_PUSH_HOSTS =
  /^([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const isWebPushEndpoint = (value: string) => {
  const { protocol, hostname, port, username } = new URL(value);
  return protocol === 'https:' && !port && !username && WEB_PUSH_HOSTS.test(hostname);
};
/** Dónde y con qué claves recibe avisos un navegador (Push API). */
export const WebPushSubscriptionSchema = z
  .object({
    endpoint: z.url().max(1000).refine(isWebPushEndpoint),
    keys: z
      .object({
        p256dh: z.string().regex(/^[\w-]{87}$/),
        auth: z.string().regex(/^[\w-]{22}$/),
      })
      .strict(),
  })
  .strict();
export type WebPushSubscription = z.infer<typeof WebPushSubscriptionSchema>;

/** Para los códigos que se copian a mano. Sin letras que se confundan con números. */
export const LINK_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
/** El navegador que quiere avisos con la pestaña cerrada (D-294). */
export const PushSubscriptionRequestSchema = z
  .object({ subscription: WebPushSubscriptionSchema, language: LocaleSchema })
  .strict();
export type PushSubscriptionRequest = z.infer<typeof PushSubscriptionRequestSchema>;
export const PushKeySchema = z.object({ key: z.string() }).strict();

/** Quién reparte los avisos de un móvil: Apple a un iPhone, Google a un Android (D-301). */
const PUSH_ADDRESS = { apple: /^[0-9a-f]{64,200}$/, google: /^[\w:-]{64,4096}$/ };

/** El móvil que quiere avisos con la app cerrada, y su dirección en quien se los reparte. */
export const PushTokenSchema = z
  .object({
    token: z.string(),
    via: z.enum(['apple', 'google']).default('apple'),
    language: LocaleSchema,
    /**
     * La clave que ha hecho este móvil para que sus avisos digan quién escribe y qué (D-299). Con ella
     * va cerrado el mensaje, que ya llega cifrado de extremo a extremo. Sin ella, son genéricos.
     */
    previewKey: z.base64().length(44).optional(),
  })
  .strict()
  .refine(({ token, via }) => PUSH_ADDRESS[via].test(token), { path: ['token'] });
/** Como lo manda la app: sin decir quién los reparte, es Apple. */
export type PushToken = z.input<typeof PushTokenSchema>;

/**
 * Un iPhone sin la cuenta de desarrollador de Apple no recibe avisos: los recoge él (D-293). Con la
 * llave, que no abre nada más, pregunta si hay algo nuevo aunque la app no esté en marcha.
 */
export const NoticeMailboxRequestSchema = z.object({ language: LocaleSchema }).strict();
export type NoticeMailboxRequest = z.infer<typeof NoticeMailboxRequestSchema>;
export const NoticeMailboxSchema = z.object({ key: z.string().regex(/^[\w-]{43}$/) }).strict();
export type NoticeMailbox = z.infer<typeof NoticeMailboxSchema>;
export const NOTICE_KEY_HEADER = 'x-lumen-notices';
/** Lo que ya se ha enseñado o visto no vuelve a salir. */
export const WaitingNoticeQuerySchema = z.object({ after: IsoDateTimeSchema }).strict();
export type WaitingNoticeQuery = z.infer<typeof WaitingNoticeQuerySchema>;
export const WaitingNoticeSchema = z
  .object({
    notice: z
      .object({ title: z.string(), body: z.string(), href: z.string(), at: IsoDateTimeSchema })
      .strict()
      .nullable(),
  })
  .strict();
export type WaitingNotice = z.infer<typeof WaitingNoticeSchema>;

export type NotificationPrefs = z.infer<typeof NotificationPrefsSchema>;
export const NOTIFICATION_DEFAULTS: NotificationPrefs = {
  topics: Object.fromEntries(NOTIFICATION_TOPICS.map((t) => [t, true])) as Record<
    NotificationTopic,
    boolean
  >,
  quietHours: false,
  lockScreenContent: true,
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
