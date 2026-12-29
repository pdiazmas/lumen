import { z } from 'zod';
import { IdSchema, INVISIBLE, IsoDateTimeSchema, LocaleSchema } from './common';

/** Versión vigente de los Términos y la Política de privacidad (NUC-23). */
export const CURRENT_TERMS_VERSION = '2026-12';
/**
 * La última versión con un cambio importante: quien aceptó una anterior tiene que aceptar la vigente
 * para seguir. Con un cambio menor solo sube `CURRENT_TERMS_VERSION` y no se pregunta a nadie.
 */
export const TERMS_REQUIRED_SINCE = '2026-12';

/** @usuario: de 3 a 35 caracteres, letras minúsculas, números, punto y guion bajo (NUC-02). */
export const USERNAME_PATTERN = /^(?![._])(?!.*[._]$)(?!.*\.\.)[a-z0-9._]{3,35}$/;
export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_PATTERN, 'De 3 a 35 caracteres: letras, números, punto o guion bajo.');

/** Nombre visible: sin caracteres invisibles ni de sentido de lectura, y con algo que leer. */
export const DisplayNameSchema = z
  .string()
  .transform((name) => name.replace(INVISIBLE, '').trim())
  .pipe(z.string().min(1).max(50));

/** Contraseña de la verificación en dos pasos: mínimo 12 caracteres, de los que sean (NUC-04). */
export const SecondFactorPasswordSchema = z.string().min(12).max(128);

export const PhoneSchema = z
  .string()
  .regex(/^\+[1-9]\d{7,14}$/, 'Teléfono en formato internacional.');
export const EmailSchema = z.email().max(254).toLowerCase();

export const DestinationSchema = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('phone'), destination: PhoneSchema }).strict(),
  z.object({ channel: z.literal('email'), destination: EmailSchema }).strict(),
]);
export type Destination = z.infer<typeof DestinationSchema>;

/** Correo y teléfono de la cuenta propia: con ellos se entra. Uno de cada, y siempre al menos uno. */
export const ContactChannelSchema = z.enum(['phone', 'email']);
export type ContactChannel = z.infer<typeof ContactChannelSchema>;
export const AccountContactInfoSchema = z
  .object({ channel: ContactChannelSchema, destination: z.string() })
  .strict();
export type AccountContactInfo = z.infer<typeof AccountContactInfoSchema>;
export const AccountContactsResponseSchema = z
  .object({ contacts: z.array(AccountContactInfoSchema) })
  .strict();
export const ContactStartRequestSchema = z
  .object({ contact: DestinationSchema, language: LocaleSchema.optional() })
  .strict();
export type ContactStartRequest = z.infer<typeof ContactStartRequestSchema>;

/** Por dónde puede enviar códigos este servidor: la app solo ofrece lo que de verdad llega. */
export const AccessMethodsSchema = z
  .object({ channels: z.array(z.enum(['phone', 'email'])) })
  .strict();
export type AccessMethods = z.infer<typeof AccessMethodsSchema>;

/**
 * El nombre lo escribe quien entra y sale en el aviso de sesión nueva: una sola línea y sin
 * caracteres que den la vuelta al texto.
 */
const DeviceNameSchema = z
  .string()
  .max(200)
  .transform((name) =>
    name
      .replace(INVISIBLE, '')
      .replace(/[\s\p{Cc}]+/gu, ' ')
      .trim()
      .slice(0, 40),
  )
  .pipe(z.string().min(1));

export const DeviceInfoSchema = z
  .object({
    name: DeviceNameSchema,
    platform: z.enum(['ios', 'android', 'web', 'desktop']),
  })
  .strict();
export type DeviceInfo = z.infer<typeof DeviceInfoSchema>;

/** Inicio de acceso con código (NUC-01). Para crear cuenta hacen falta términos y mayoría de edad. */
export const OtpStartRequestSchema = z
  .object({
    contact: DestinationSchema,
    termsVersion: z.string().max(20).optional(),
    adultConfirmed: z.boolean().optional(),
    /** Idioma del mensaje con el código. */
    language: LocaleSchema.optional(),
  })
  .strict();
export type OtpStartRequest = z.infer<typeof OtpStartRequestSchema>;

export const OtpStartResponseSchema = z
  .object({
    challengeId: z.string().min(16).max(64),
    expiresAt: IsoDateTimeSchema,
    resendAfterSeconds: z.number().int(),
  })
  .strict();
export type OtpStartResponse = z.infer<typeof OtpStartResponseSchema>;

/** Confirmar la identidad dentro de una sesión, antes de una acción delicada (EST-60). */
export const ConfirmationStartRequestSchema = z
  .object({ language: LocaleSchema.optional() })
  .strict();
export const ConfirmationStartSchema = OtpStartResponseSchema.extend({
  channel: z.enum(['phone', 'email']),
}).strict();
export type ConfirmationStart = z.infer<typeof ConfirmationStartSchema>;
export const ConfirmationRequestSchema = z
  .object({ challengeId: z.string().min(16).max(64), code: z.string().regex(/^\d{6}$/) })
  .strict();
export type ConfirmationRequest = z.infer<typeof ConfirmationRequestSchema>;

export const ContactVerifyRequestSchema = ConfirmationRequestSchema.extend({
  language: LocaleSchema.optional(),
}).strict();
export type ContactVerifyRequest = z.infer<typeof ContactVerifyRequestSchema>;

export const OtpVerifyRequestSchema = z
  .object({
    challengeId: z.string().min(16).max(64),
    code: z.string().regex(/^\d{6}$/),
    device: DeviceInfoSchema,
  })
  .strict();
export type OtpVerifyRequest = z.infer<typeof OtpVerifyRequestSchema>;

export const SessionTokensSchema = z
  .object({
    accessToken: z.string(),
    accessExpiresAt: IsoDateTimeSchema,
    refreshToken: z.string(),
    refreshExpiresAt: IsoDateTimeSchema,
  })
  .strict();
export type SessionTokens = z.infer<typeof SessionTokensSchema>;

/** Estado de la verificación de identidad y edad (NUC-05, NUC-06). */
export const VerificationStateSchema = z.enum([
  'none',
  'pending',
  'approved',
  'rejected',
  'underage',
]);
export type VerificationState = z.infer<typeof VerificationStateSchema>;

export const AccountSchema = z
  .object({
    id: IdSchema,
    username: z.string().nullable(),
    displayName: z.string().nullable(),
    /** `closed`: cerrada por moderación; solo ve el motivo, reclama, y se lleva o borra sus datos. */
    status: z.enum(['active', 'frozen', 'closed']),
    /** Desde cuándo está congelada por el bloqueo de emergencia (NUC-25). */
    frozenAt: IsoDateTimeSchema.nullable(),
    /** Insignia de verificado (NUC-07): solo con identidad aprobada y mayor de edad. */
    verified: z.boolean(),
    verification: VerificationStateSchema,
    secondFactor: z.boolean(),
    passkeys: z.number().int(),
    /** Los Términos han cambiado en algo importante y aún no los ha aceptado. Si no, no viene. */
    termsPending: z.literal(true).optional(),
  })
  .strict();
export type Account = z.infer<typeof AccountSchema>;

/** Aceptar los Términos vigentes: dice qué versión ha leído, que es la que lleva dentro la app. */
export const AcceptTermsRequestSchema = z.object({ version: z.string().max(20) }).strict();
export type AcceptTermsRequest = z.infer<typeof AcceptTermsRequestSchema>;

export const AuthResultSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('authenticated'),
      created: z.boolean(),
      account: AccountSchema,
      tokens: SessionTokensSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('second_factor_required'),
      pendingId: z.string(),
      hint: z.string().nullable(),
      /** Un servidor anterior no lo manda. */
      username: z.string().nullable().optional(),
    })
    .strict(),
]);
export type AuthResult = z.infer<typeof AuthResultSchema>;

export const SecondFactorLoginRequestSchema = z
  .object({ pendingId: z.string().min(16).max(64), password: z.string().min(1).max(128) })
  .strict();

/**
 * El móvil como autenticador (D-290): lo que un navegador pide y se aprueba desde la app. `requestId`
 * es secreto y solo lo tiene quien lo pidió; `number`, lo que hay que escribir en el móvil para que
 * nadie apruebe a ciegas una petición que no es suya.
 */
const REQUEST_ID = z.string().min(16).max(64);
export const APPROVAL_KINDS = ['login', 'second_factor', 'confirm'] as const;
const ApprovalKindSchema = z.enum(APPROVAL_KINDS);
export type ApprovalKind = z.infer<typeof ApprovalKindSchema>;
/** Diez letras y números sin los que se confunden: lo que se escribe a mano si no se puede escanear. */
export const LINK_CODE_LENGTH = 10;
const LinkCodeSchema = z.string().regex(/^[2-9A-HJKMNP-Z]{10}$/);
/** La clave de la copia de los chats, cifrada en el móvil con otra que el servidor no ve. */
const SealedChatsSchema = z.string().min(1).max(500);

export const LinkStartRequestSchema = z.object({ deviceName: DeviceNameSchema }).strict();
export const LinkStartSchema = z
  .object({ requestId: REQUEST_ID, code: LinkCodeSchema, expiresAt: IsoDateTimeSchema })
  .strict();
export type LinkStart = z.infer<typeof LinkStartSchema>;
export const SecondFactorApprovalRequestSchema = z.object({ pendingId: REQUEST_ID }).strict();
export const ApprovalStartSchema = z
  .object({
    requestId: REQUEST_ID,
    number: z.number().int().min(10).max(99),
    expiresAt: IsoDateTimeSchema,
  })
  .strict();
export type ApprovalStart = z.infer<typeof ApprovalStartSchema>;

export const ApprovalClaimRequestSchema = z.object({ requestId: REQUEST_ID }).strict();
/** `result`: la sesión, si lo que se pedía era entrar. */
export const ApprovalClaimSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('waiting') }).strict(),
  z.object({ status: z.literal('denied') }).strict(),
  z
    .object({
      status: z.literal('approved'),
      result: AuthResultSchema.nullable(),
      chats: SealedChatsSchema.nullable(),
    })
    .strict(),
]);
export type ApprovalClaim = z.infer<typeof ApprovalClaimSchema>;

/** Lo que ve el móvil de una petición antes de decidir. */
export const ApprovalSchema = z
  .object({
    id: IdSchema,
    kind: ApprovalKindSchema,
    deviceName: z.string(),
    createdAt: IsoDateTimeSchema,
    expiresAt: IsoDateTimeSchema,
  })
  .strict();
export type Approval = z.infer<typeof ApprovalSchema>;
export const LinkFindRequestSchema = z.object({ code: LinkCodeSchema }).strict();
export const LinkApproveRequestSchema = LinkFindRequestSchema.extend({
  chats: SealedChatsSchema.optional(),
}).strict();
export type LinkApproveRequest = z.infer<typeof LinkApproveRequestSchema>;
export const ApproveRequestSchema = z.object({ number: ApprovalStartSchema.shape.number }).strict();

export const RefreshRequestSchema = z
  .object({ refreshToken: z.string().min(16).max(128) })
  .strict();

export const SetUsernameRequestSchema = z
  // Sin nombre visible no se toca el que hay: al cambiar solo el @usuario no se repone uno antiguo.
  .object({ username: UsernameSchema, displayName: DisplayNameSchema.optional() })
  .strict();
export type SetUsernameRequest = z.infer<typeof SetUsernameRequestSchema>;

export const UsernameAvailabilitySchema = z.object({ available: z.boolean() }).strict();

export const EnableSecondFactorRequestSchema = z
  .object({ password: SecondFactorPasswordSchema, hint: z.string().trim().max(60).optional() })
  .strict()
  .refine(({ password, hint }) => !hint?.toLowerCase().includes(password.toLowerCase()), {
    path: ['hint'],
    message: 'La pista no puede ser la contraseña.',
  });
export type EnableSecondFactorRequest = z.infer<typeof EnableSecondFactorRequestSchema>;

/** Passkeys (NUC-03): las opciones y respuestas siguen el formato JSON de WebAuthn. */
const WebAuthnJson = z.record(z.string(), z.unknown());
export const PasskeyOptionsResponseSchema = z
  .object({ challengeId: z.string(), options: WebAuthnJson })
  .strict();
export const PasskeyRegisterRequestSchema = z
  .object({
    challengeId: z.string().min(16).max(64),
    name: z.string().trim().min(1).max(60),
    response: WebAuthnJson,
  })
  .strict();
export const PasskeyLoginRequestSchema = z
  .object({
    challengeId: z.string().min(16).max(64),
    response: WebAuthnJson,
    device: DeviceInfoSchema,
  })
  .strict();
export const PasskeySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    createdAt: IsoDateTimeSchema,
    lastUsedAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type Passkey = z.infer<typeof PasskeySchema>;

/** Sesiones (NUC-11, NUC-13). */
export const SessionSchema = z
  .object({
    id: IdSchema,
    deviceName: z.string(),
    platform: DeviceInfoSchema.shape.platform,
    createdAt: IsoDateTimeSchema,
    lastSeenAt: IsoDateTimeSchema,
    current: z.boolean(),
  })
  .strict();
export type Session = z.infer<typeof SessionSchema>;

/** Verificación de identidad (NUC-05): el documento y el selfie van directos al proveedor. */
/** Identificador opaco de la sesión del proveedor de verificación. */
export const VerificationSessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/);
export const VerificationStartResponseSchema = z
  .object({
    sessionId: VerificationSessionIdSchema,
    /** Página del proveedor donde se hace; falta con la verificación simulada. */
    url: z.url({ protocol: /^https$/ }).optional(),
  })
  .strict();
export const VerificationResultSchema = z
  .object({ verification: VerificationStateSchema })
  .strict();
export type VerificationResult = z.infer<typeof VerificationResultSchema>;

/** Perfil público mínimo para encontrar a alguien y escribirle (NUC-02, MSG-01). */
export const PublicProfileSchema = z
  .object({
    accountId: IdSchema,
    username: z.string(),
    displayName: z.string().nullable(),
    verified: z.boolean(),
  })
  .strict();
export type PublicProfile = z.infer<typeof PublicProfileSchema>;

/** Perfiles de varias cuentas a la vez: los de una bandeja o un grupo, sin una petición por persona. */
export const MAX_PROFILES = 100;
export const ProfilesRequestSchema = z
  .object({ ids: z.array(IdSchema).min(1).max(MAX_PROFILES) })
  .strict();
/** Un @usuario o un nombre como se escribe: con tildes, espacios, guiones o apóstrofos («l’Anna»). */
export const DirectorySearchQuerySchema = z
  .object({
    q: z
      .string()
      .normalize()
      .trim()
      .toLowerCase()
      .regex(/^@?[\p{L}\p{N}._' ’·-]{2,35}$/u),
  })
  .strict();
export const DirectorySearchResponseSchema = z
  .object({ profiles: z.array(PublicProfileSchema) })
  .strict();
