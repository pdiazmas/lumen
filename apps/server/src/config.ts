import {
  EmailSchema,
  parsePillarList,
  SPENDING_LIMITS,
  type Pillar,
  type SpendingLimits,
} from '@lumen/contracts';
import { z } from 'zod';

/** Lo que se copia de la web de un proveedor suele traer comillas, espacios o un salto de línea. */
const unwrap = (value: string) =>
  value
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();
const pasted = z.string().transform(unwrap);
/** Una credencial viaja en una cabecera HTTP: solo caracteres visibles y sin espacios. */
const credential = pasted.pipe(
  z.string().regex(/^[\x21-\x7e]*$/, 'Lleva caracteres que no valen: cópiala de nuevo'),
);

const databaseUrl = pasted.pipe(z.url({ protocol: /^postgres(ql)?$/ }));

export const EnvSchema = z.object({
  /**
   * `preview` es la versión de prueba alojada en internet: proveedores simulados y datos sintéticos,
   * como en desarrollo, pero detrás de HTTPS y con el buzón de códigos cerrado con clave.
   */
  NODE_ENV: z.enum(['development', 'test', 'preview', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('127.0.0.1'),
  /** Puerto interno de las métricas Prometheus (NFR-12). Vacío = sin métricas. */
  METRICS_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  METRICS_HOST: z.string().default('127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LUMEN_PILLARS: z.string().optional(),
  /** Peticiones por minuto y por cliente (SEC-12). */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
  /** Tamaño máximo del cuerpo JSON (SEC-12). */
  BODY_LIMIT: z
    .string()
    .regex(/^\d+(kb|mb)$/)
    .default('100kb'),
  /**
   * Cuántos proxies propios hay delante en internet: la IP de cada cliente se lee contando desde el
   * final de `X-Forwarded-For`. De menos, todos comparten límites; de más, cualquiera se inventa la suya.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(5).default(1),
  /** Carpeta con la app compilada para el navegador. Vacío = el servidor solo es la API. */
  WEB_DIR: z.string().optional(),
  /** Dirección pública del servidor: con ella y `WEB_DIR`, los avisos del navegador. */
  PUBLIC_URL: z.url({ protocol: /^https$/ }).optional(),
  /** La pone Render sola. */
  RENDER_EXTERNAL_URL: z.string().optional(),
  /** Orígenes web permitidos, separados por comas. Vacío = ninguno (la app móvil no usa CORS). */
  CORS_ORIGINS: z.string().default(''),
  /** Con todas las bases en el mismo PostgreSQL, de aquí sale la de cada módulo. */
  DATABASE_SERVER_URL: databaseUrl.optional(),
  /** Base de datos de identidad, separada del resto (NFR-08). */
  IDENTITY_DATABASE_URL: databaseUrl.optional(),
  /** Clave maestra de identidad en base64 (32 bytes). Viene del gestor de secretos (regla 6). */
  IDENTITY_MASTER_KEY: z.base64().optional(),
  /** Dominio de las passkeys y orígenes desde los que se crean (NUC-03). */
  WEBAUTHN_RP_ID: z.string().default('localhost'),
  WEBAUTHN_ORIGINS: z.string().default('http://localhost:8081'),
  /** Base de datos de la mensajería, separada (NFR-08). Necesita la identidad. */
  MESSAGING_DATABASE_URL: databaseUrl.optional(),
  /** Base de datos del pilar Social, con su propio esquema (NFR-08). Necesita la identidad. */
  SOCIAL_DATABASE_URL: databaseUrl.optional(),
  /** Base de datos del pilar Citas, con su propio esquema (NFR-08). Necesita la identidad. */
  CITAS_DATABASE_URL: databaseUrl.optional(),
  CITAS_MASTER_KEY: z.base64().optional(),
  /** Moderación del Núcleo (TRV-07, CUM-02), con su propia base de datos. Necesita la identidad. */
  MODERATION_DATABASE_URL: databaseUrl.optional(),
  /** Mirar solo si hay desnudos en las fotos y los vídeos publicados: pide unos 150 MB de memoria a ratos. */
  MEDIA_SCREENING: z.enum(['true', 'false']).default('true'),
  /** Personal y panel interno (SEC-21): base de datos, clave maestra y dominio de las llaves. */
  STAFF_DATABASE_URL: databaseUrl.optional(),
  SUPPORT_DATABASE_URL: databaseUrl.optional(),
  /** Libro contable de la Cartera (BAN), en su propia base de datos (NFR-08). Necesita la identidad. */
  LEDGER_DATABASE_URL: databaseUrl.optional(),
  /** Topes de envío de Banco, en céntimos; sin ellos valen los de `SPENDING_LIMITS`. */
  BANK_DAILY_LIMIT_CENTS: z.coerce.number().int().min(1).optional(),
  BANK_MONTHLY_LIMIT_CENTS: z.coerce.number().int().min(1).optional(),
  BANK_PAYROLL_LIMIT_CENTS: z.coerce.number().int().min(1).optional(),
  /** Días de espera para transferir a otros bancos; sin él vale `EXTERIOR_WAIT_DAYS`. */
  BANK_EXTERIOR_WAIT_DAYS: z.coerce.number().int().min(0).optional(),
  /** Pilar Comida (COM), en su propia base de datos. Necesita la Cartera para cobrar. */
  COMIDA_DATABASE_URL: databaseUrl.optional(),
  /** Pilar Tienda (TIE), en su propia base de datos. Necesita la Cartera para cobrar. */
  TIENDA_DATABASE_URL: databaseUrl.optional(),
  /** Pilar Trabajo (TRA), en su propia base de datos. */
  TRABAJO_DATABASE_URL: databaseUrl.optional(),
  /** Passkey obligatoria para gestionar empresas (EMP-09). Sin valor: solo en producción. */
  EMPLOYER_PASSKEY_REQUIRED: z.enum(['true', 'false']).optional(),
  /** Pedir un código antes de borrar la cuenta o quitar el segundo paso o una passkey (EST-60). */
  CONFIRM_SENSITIVE_ACTIONS: z.enum(['true', 'false']).optional(),
  /** Anuncios en Reels (EMP-06). Sin valor: encendidos salvo en producción (TRV-18). */
  REEL_ADS_ENABLED: z.enum(['true', 'false']).optional(),
  /** Analítica de producto (TRV-12): solo recuentos diarios anónimos. */
  ANALYTICS_DATABASE_URL: databaseUrl.optional(),
  STAFF_MASTER_KEY: z.base64().optional(),
  /** Doble control del personal (SEG-52): se enciende cuando hay una segunda persona de seguridad. */
  STAFF_DUAL_CONTROL: z.enum(['true', 'false']).optional(),
  ADMIN_WEBAUTHN_RP_ID: z.string().default('localhost'),
  ADMIN_ORIGINS: z.string().default('http://localhost:3001'),
  /** Almacenamiento S3 portable para copias y archivos ya cifrados en el dispositivo. */
  S3_ENDPOINT: pasted.pipe(z.url()).optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z
    .string()
    .regex(/^[a-z0-9.-]{3,63}$/)
    .optional(),
  S3_ACCESS_KEY: credential.optional(),
  S3_SECRET_KEY: credential.optional(),
  /** Ancho máximo de los vídeos recodificados: con 720 basta un servidor de 512 MB. */
  /** Lo que caben todas las bases juntas, si el alojamiento pone un tope. */
  DATABASE_LIMIT_MB: z.coerce.number().int().positive().optional(),
  VIDEO_MAX_WIDTH: z.coerce.number().int().min(360).max(1080).default(1080),
  /** Solo en desarrollo sin S3: carpeta donde se guardan los archivos subidos. */
  DEV_BLOB_DIR: z.string().min(1).default('.data/blobs'),
  /** Servidor de llamadas LiveKit autoalojado (MSG-17): dirección para los móviles y credenciales. */
  LIVEKIT_URL: z.url().optional(),
  LIVEKIT_API_KEY: z.string().min(3).optional(),
  LIVEKIT_API_SECRET: z.string().min(32).optional(),
  /** Envío de emails con Brevo: clave de su API y remitente verificado allí. */
  BREVO_API_KEY: credential.optional(),
  EMAIL_FROM: pasted.pipe(z.union([z.literal(''), z.email()])).optional(),
  /** A quién se avisa de una avería del servidor. Sin ella, al remitente de los correos. */
  ALERT_EMAIL: pasted.pipe(z.email()).optional(),
  /** Envío de SMS con Twilio: cuenta, clave y número (o servicio de mensajes, MG…) desde el que salen. */
  TWILIO_ACCOUNT_SID: credential.optional(),
  TWILIO_AUTH_TOKEN: credential.optional(),
  TWILIO_FROM: credential.optional(),
  /** Países a los que se envían SMS, por prefijo: evita el fraude con números de tarificación cara. */
  SMS_PREFIXES: z.string().default('+34'),
  /** Clave para leer el buzón simulado de SMS y emails. Obligatoria en `preview`. */
  DEV_OUTBOX_KEY: z.string().min(24).optional(),
  /** Avisos con la app cerrada en iPhone: llave .p8 de Apple (tal cual o en base64) y sus datos. */
  APNS_KEY: pasted.optional(),
  APNS_KEY_ID: credential.optional(),
  APNS_TEAM_ID: credential.optional(),
  APNS_TOPIC: credential.optional(),
  /** Solo para una app instalada desde Xcode; la de TestFlight y la tienda usan la de verdad. */
  APNS_SANDBOX: z.enum(['true', 'false']).optional(),
  /** Avisos con la app cerrada en Android: la cuenta de servicio de Firebase (su JSON, tal cual o en base64). */
  FCM_SERVICE_ACCOUNT: pasted.optional(),
  /** Verificación de identidad real con Didit: clave de su API y flujo creado en su consola. */
  DIDIT_API_KEY: credential.optional(),
  DIDIT_WORKFLOW_ID: pasted.pipe(z.uuid()).optional(),
  /** Cobros con tarjeta de la Tienda en la edición sin Banco: clave secreta de Stripe. */
  STRIPE_SECRET_KEY: credential.pipe(z.string().regex(/^(sk|rk)_(test|live)_/)).optional(),
  /** La cuenta con la que Apple y Google prueban la app, y su código fijo (D-298). */
  REVIEW_EMAIL: pasted.pipe(EmailSchema).optional(),
  REVIEW_CODE: pasted.pipe(z.string().regex(/^\d{6}$/)).optional(),
  /** Resultado del proveedor de verificación simulado, si no hay uno real. */
  KYC_FAKE_OUTCOME: z
    .enum(['approved', 'rejected', 'needs_review', 'underage'])
    .default('approved'),
});

export interface AppConfig {
  env: 'development' | 'test' | 'preview' | 'production';
  /** Avisos en iPhone con la app cerrada; sin él no salen. */
  apns?: ApnsConfig;
  /** Avisos en Android con la app cerrada; sin él no salen. */
  google?: GoogleConfig;
  /** Buzón simulado de códigos: abierto en desarrollo, con clave en `preview`, inexistente en el resto. */
  devOutbox?: { key?: string };
  port: number;
  host: string;
  metrics?: { port: number; host: string };
  logLevel: string;
  pillars: Pillar[];
  rateLimitPerMinute: number;
  bodyLimit: string;
  corsOrigins: string[];
  /** La app para el navegador, si se sirve desde aquí. */
  webDir?: string;
  /** Dirección pública del servidor. */
  publicUrl?: string;
  /** Proxies de los que se acepta la IP del cliente; 0 si el servidor recibe directamente. */
  trustedProxies: number;
  videoMaxWidth: number;
  /** En bytes; nulo si no hay tope. */
  databaseLimit: number | null;
  identity?: {
    databaseUrl: string;
    masterKey: Uint8Array;
    webauthn: { rpId: string; rpName: string; origins: string[] };
    /** Sin él, la verificación es simulada. */
    didit?: DiditConfig;
    fakeKycOutcome: 'approved' | 'rejected' | 'needs_review' | 'underage';
    /** Recuperar la cuenta con el documento: solo en desarrollo mientras la verificación sea simulada. */
    recoveryOpen: boolean;
    reviewer?: { email: string; code: string };
  };
  /** Las acciones delicadas piden confirmar la identidad con un código (EST-60). */
  confirmSensitive: boolean;
  /** Se intercalan anuncios en Reels (EMP-06). */
  reelAds: boolean;
  messaging?: { databaseUrl: string };
  social?: { databaseUrl: string };
  citas?: { databaseUrl: string; masterKey: Uint8Array };
  moderation?: { databaseUrl: string; screenMedia: boolean };
  support?: { databaseUrl: string };
  analytics?: { databaseUrl: string };
  ledger?: { databaseUrl: string; limits: SpendingLimits; exteriorWaitDays?: number };
  comida?: { databaseUrl: string };
  tienda?: { databaseUrl: string };
  trabajo?: { databaseUrl: string; employerPasskeyRequired: boolean };
  staff?: {
    databaseUrl: string;
    masterKey: Uint8Array;
    webauthn: { rpId: string; rpName: string; origins: string[] };
    dualControl: boolean;
  };
  email?: EmailConfig;
  sms?: SmsConfig;
  s3?: S3Config;
  devBlobDir: string;
  /** Sin él, los cobros con tarjeta de la Tienda son simulados. */
  stripe?: StripeConfig;
  livekit?: LiveKitConfig;
}

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

export interface EmailConfig {
  apiKey: string;
  from: string;
  /** Quién recibe los avisos de avería. */
  alerts: string;
}

export interface SmsConfig {
  accountSid: string;
  authToken: string;
  from: string;
  prefixes: string[];
}

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface ApnsConfig {
  /** En PEM. */
  key: string;
  keyId: string;
  teamId: string;
  topic: string;
  sandbox: boolean;
}

export interface GoogleConfig {
  projectId: string;
  clientEmail: string;
  /** En PEM. */
  key: string;
}

export interface DiditConfig {
  apiKey: string;
  workflowId: string;
}

export interface StripeConfig {
  secretKey: string;
  /** A dónde se vuelve desde su página. */
  publicUrl: string;
}

type EnvValues = z.infer<typeof EnvSchema>;

/** ¿Está en internet, delante de personas? */
const hosted = (e: EnvValues) => e.NODE_ENV === 'preview' || e.NODE_ENV === 'production';

/**
 * Un servicio se configura entero o nada: a medias, el servidor arrancaría sin él y sin decirlo.
 * Devuelve si está configurado.
 */
function complete<K extends keyof EnvValues>(
  e: EnvValues,
  what: string,
  ...names: K[]
): e is EnvValues & Record<K, NonNullable<EnvValues[K]>> {
  const missing = names.filter((name) => !e[name]);
  if (missing.length === names.length) return false;
  if (missing.length) throw new Error(`Para ${what} falta ${missing.join(', ')}`);
  return true;
}

function s3Config(e: EnvValues): S3Config | undefined {
  // Las credenciales solas no bastan para pensar que se quiere: .env.example las trae puestas.
  if (!e.S3_ENDPOINT && !e.S3_BUCKET) return undefined;
  if (
    !complete(e, 'guardar archivos', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY')
  )
    return undefined;
  return {
    endpoint: e.S3_ENDPOINT,
    region: e.S3_REGION,
    bucket: e.S3_BUCKET,
    accessKeyId: e.S3_ACCESS_KEY,
    secretAccessKey: e.S3_SECRET_KEY,
  };
}

function apnsConfig(e: EnvValues): ApnsConfig | undefined {
  const names = ['APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_TOPIC'] as const;
  if (!complete(e, 'los avisos en iPhone', ...names)) return undefined;
  const { APNS_KEY: key } = e;
  return {
    key: key.includes('PRIVATE KEY') ? key : Buffer.from(key, 'base64').toString('utf8'),
    keyId: e.APNS_KEY_ID,
    teamId: e.APNS_TEAM_ID,
    topic: e.APNS_TOPIC,
    sandbox: e.APNS_SANDBOX === 'true',
  };
}

const ServiceAccountSchema = z.object({
  project_id: z.string().regex(/^[a-z0-9-]+$/),
  client_email: EmailSchema,
  private_key: z.string().includes('PRIVATE KEY'),
});

function googleConfig({ FCM_SERVICE_ACCOUNT: pasted }: EnvValues): GoogleConfig | undefined {
  if (!pasted) return undefined;
  const json = pasted.startsWith('{') ? pasted : Buffer.from(pasted, 'base64').toString('utf8');
  let account: z.infer<typeof ServiceAccountSchema>;
  try {
    account = ServiceAccountSchema.parse(JSON.parse(json));
  } catch {
    // Sin el detalle: el error llevaría trozos de la llave a los registros.
    throw new Error('FCM_SERVICE_ACCOUNT no es el JSON de una cuenta de servicio de Firebase');
  }
  return {
    projectId: account.project_id,
    clientEmail: account.client_email,
    key: account.private_key,
  };
}

function diditConfig(e: EnvValues): DiditConfig | undefined {
  if (!complete(e, 'verificar identidades', 'DIDIT_API_KEY', 'DIDIT_WORKFLOW_ID')) return undefined;
  return { apiKey: e.DIDIT_API_KEY, workflowId: e.DIDIT_WORKFLOW_ID };
}

/** Con dinero de verdad solo en producción, y en producción solo con dinero de verdad. */
function stripeConfig(e: EnvValues): StripeConfig | undefined {
  const secretKey = e.STRIPE_SECRET_KEY;
  if (!secretKey) return undefined;
  if (secretKey.includes('_live_') !== (e.NODE_ENV === 'production'))
    throw new Error('STRIPE_SECRET_KEY: la clave real es solo para producción y la de pruebas, no');
  const publicUrl = publicUrlOf(e);
  if (!publicUrl) throw new Error('Para cobrar con tarjeta falta PUBLIC_URL');
  return { secretKey, publicUrl };
}

const publicUrlOf = (e: EnvValues) => (e.PUBLIC_URL ?? e.RENDER_EXTERNAL_URL)?.replace(/\/$/, '');

function emailConfig(e: EnvValues): EmailConfig | undefined {
  if (!complete(e, 'enviar emails', 'BREVO_API_KEY', 'EMAIL_FROM')) return undefined;
  return {
    apiKey: e.BREVO_API_KEY,
    from: e.EMAIL_FROM,
    alerts: e.ALERT_EMAIL ?? e.EMAIL_FROM,
  };
}

function smsConfig(e: EnvValues): SmsConfig | undefined {
  if (!complete(e, 'enviar SMS', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM'))
    return undefined;
  return {
    accountSid: e.TWILIO_ACCOUNT_SID,
    authToken: e.TWILIO_AUTH_TOKEN,
    from: e.TWILIO_FROM,
    prefixes: list(e.SMS_PREFIXES),
  };
}

function liveKitConfig(e: EnvValues): LiveKitConfig | undefined {
  if (!complete(e, 'las llamadas', 'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'))
    return undefined;
  return { url: e.LIVEKIT_URL, apiKey: e.LIVEKIT_API_KEY, apiSecret: e.LIVEKIT_API_SECRET };
}

const list = (value: string) =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Clave maestra de 32 bytes en base64, desde el gestor de secretos (SEC-16). */
function masterKey(name: string, value: string): Uint8Array {
  const key = Uint8Array.from(Buffer.from(value, 'base64'));
  if (key.length !== 32) throw new Error(`${name} debe tener 32 bytes`);
  return key;
}

/** Sin identidad no hay ningún módulo: en internet sería un servidor vacío que dice estar bien. */
function identityConfig(e: EnvValues): AppConfig['identity'] {
  if (!complete(e, 'las cuentas', 'IDENTITY_DATABASE_URL', 'IDENTITY_MASTER_KEY')) {
    if (hosted(e)) throw new Error('Faltan IDENTITY_DATABASE_URL e IDENTITY_MASTER_KEY');
    return undefined;
  }
  return {
    databaseUrl: e.IDENTITY_DATABASE_URL,
    masterKey: masterKey('IDENTITY_MASTER_KEY', e.IDENTITY_MASTER_KEY),
    webauthn: { rpId: e.WEBAUTHN_RP_ID, rpName: 'LUMEN', origins: list(e.WEBAUTHN_ORIGINS) },
    didit: diditConfig(e),
    fakeKycOutcome: e.KYC_FAKE_OUTCOME,
    recoveryOpen: !hosted(e),
    reviewer: complete(e, 'que las tiendas revisen la app', 'REVIEW_EMAIL', 'REVIEW_CODE')
      ? { email: e.REVIEW_EMAIL, code: e.REVIEW_CODE }
      : undefined,
  };
}

/** Sin clave maestra, Citas no arranca: sus datos sensibles se guardan cifrados (SEC-15). */
function citasConfig(e: EnvValues): AppConfig['citas'] {
  if (!e.CITAS_DATABASE_URL) return undefined;
  if (!e.CITAS_MASTER_KEY) throw new Error('Falta CITAS_MASTER_KEY para el pilar Citas');
  return {
    databaseUrl: e.CITAS_DATABASE_URL,
    masterKey: masterKey('CITAS_MASTER_KEY', e.CITAS_MASTER_KEY),
  };
}

/** El panel interno exige moderación y su propia clave maestra. */
function staffConfig(e: EnvValues): AppConfig['staff'] {
  if (!e.STAFF_DATABASE_URL) return undefined;
  if (!e.STAFF_MASTER_KEY) throw new Error('Falta STAFF_MASTER_KEY para el panel interno');
  return {
    databaseUrl: e.STAFF_DATABASE_URL,
    masterKey: masterKey('STAFF_MASTER_KEY', e.STAFF_MASTER_KEY),
    webauthn: {
      rpId: e.ADMIN_WEBAUTHN_RP_ID,
      rpName: 'LUMEN interno',
      origins: list(e.ADMIN_ORIGINS),
    },
    dualControl: e.STAFF_DUAL_CONTROL === 'true',
  };
}

function devOutboxConfig(e: EnvValues): AppConfig['devOutbox'] {
  if (e.NODE_ENV === 'development') return { key: e.DEV_OUTBOX_KEY };
  if (e.NODE_ENV !== 'preview') return undefined;
  if (!e.DEV_OUTBOX_KEY) throw new Error('Falta DEV_OUTBOX_KEY: el buzón estaría abierto a todos.');
  return { key: e.DEV_OUTBOX_KEY };
}

type Env = Record<string, string | undefined>;

/** Módulos con base propia (NFR-08): `lumen_<módulo>` y su variable `<MÓDULO>_DATABASE_URL`. */
const DATABASE_MODULES = [
  'identity',
  'messaging',
  'social',
  'citas',
  'moderation',
  'staff',
  'support',
  'analytics',
  'ledger',
  'comida',
  'tienda',
  'trabajo',
] as const;

/** Con todas las bases en el mismo PostgreSQL basta DATABASE_SERVER_URL; la de un módulo manda. */
function withModuleDatabases(env: Env): Env {
  const { DATABASE_SERVER_URL: server } = EnvSchema.pick({ DATABASE_SERVER_URL: true }).parse(env);
  if (!server) return env;
  const derived = DATABASE_MODULES.map((module) => {
    const url = new URL(server);
    url.pathname = `/lumen_${module}`;
    return [`${module.toUpperCase()}_DATABASE_URL`, url.toString()];
  });
  return { ...Object.fromEntries(derived), ...env };
}

/** Vacía es lo mismo que ausente: si no, `BANK_EXTERIOR_WAIT_DAYS=` valdría cero días. */
const withoutEmpty = (env: Env): Env =>
  Object.fromEntries(Object.entries(env).filter(([, value]) => value?.trim()));

const OURS =
  /^(APNS|BANK|BREVO|CONFIRM|DEV|EMPLOYER|FCM|LIVEKIT|METRICS|REEL|S3|STAFF|TRUST|TWILIO|WEBAUTHN)_|_(DATABASE_\w+|MASTER_\w+)$/;

/** Variables que parecen de LUMEN y nadie lee: una letra de más apaga una protección en silencio. */
export const unknownVariables = (env: Env = process.env): string[] =>
  Object.keys(env).filter((name) => OURS.test(name) && !(name in EnvSchema.shape));

const read = (env: Env) => EnvSchema.parse(withModuleDatabases(withoutEmpty(env)));

/** Lo del personal y nada más: las órdenes de emergencia no piden las claves de todo LUMEN (SIM-12). */
export function loadStaffConfig(env: Env = process.env): NonNullable<AppConfig['staff']> {
  const staff = staffConfig(read(env));
  if (!staff) throw new Error('Falta DATABASE_SERVER_URL o STAFF_DATABASE_URL');
  return staff;
}

/** La base de un módulo, para una orden que solo necesita esa. */
export function moduleDatabaseUrl(module: (typeof DATABASE_MODULES)[number], env: Env): string {
  const name = `${module.toUpperCase()}_DATABASE_URL`;
  const url = withModuleDatabases(withoutEmpty(env))[name];
  if (!url) throw new Error(`Falta DATABASE_SERVER_URL o ${name}`);
  return url;
}

export function loadConfig(env: Env = process.env): AppConfig {
  const e = read(env);
  const staff = staffConfig(e);
  if (staff && !e.MODERATION_DATABASE_URL)
    throw new Error('El panel interno necesita la moderación');
  return {
    env: e.NODE_ENV,
    devOutbox: devOutboxConfig(e),
    port: e.PORT,
    host: e.HOST,
    metrics: e.METRICS_PORT ? { port: e.METRICS_PORT, host: e.METRICS_HOST } : undefined,
    logLevel: e.LOG_LEVEL,
    pillars: parsePillarList(e.LUMEN_PILLARS),
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    bodyLimit: e.BODY_LIMIT,
    corsOrigins: list(e.CORS_ORIGINS),
    webDir: e.WEB_DIR,
    publicUrl: publicUrlOf(e),
    trustedProxies: hosted(e) ? e.TRUST_PROXY_HOPS : 0,
    videoMaxWidth: e.VIDEO_MAX_WIDTH,
    databaseLimit: e.DATABASE_LIMIT_MB ? e.DATABASE_LIMIT_MB * 1024 ** 2 : null,
    identity: identityConfig(e),
    confirmSensitive: e.CONFIRM_SENSITIVE_ACTIONS
      ? e.CONFIRM_SENSITIVE_ACTIONS === 'true'
      : e.NODE_ENV === 'production',
    reelAds: e.REEL_ADS_ENABLED ? e.REEL_ADS_ENABLED === 'true' : e.NODE_ENV !== 'production',
    messaging: e.MESSAGING_DATABASE_URL ? { databaseUrl: e.MESSAGING_DATABASE_URL } : undefined,
    social: e.SOCIAL_DATABASE_URL ? { databaseUrl: e.SOCIAL_DATABASE_URL } : undefined,
    citas: citasConfig(e),
    moderation: e.MODERATION_DATABASE_URL
      ? { databaseUrl: e.MODERATION_DATABASE_URL, screenMedia: e.MEDIA_SCREENING === 'true' }
      : undefined,
    staff,
    support: e.SUPPORT_DATABASE_URL ? { databaseUrl: e.SUPPORT_DATABASE_URL } : undefined,
    analytics: e.ANALYTICS_DATABASE_URL ? { databaseUrl: e.ANALYTICS_DATABASE_URL } : undefined,
    ledger: e.LEDGER_DATABASE_URL
      ? {
          databaseUrl: e.LEDGER_DATABASE_URL,
          limits: {
            dailyCents: e.BANK_DAILY_LIMIT_CENTS ?? SPENDING_LIMITS.dailyCents,
            monthlyCents: e.BANK_MONTHLY_LIMIT_CENTS ?? SPENDING_LIMITS.monthlyCents,
            payrollCents: e.BANK_PAYROLL_LIMIT_CENTS ?? SPENDING_LIMITS.payrollCents,
          },
          exteriorWaitDays: e.BANK_EXTERIOR_WAIT_DAYS,
        }
      : undefined,
    comida: e.COMIDA_DATABASE_URL ? { databaseUrl: e.COMIDA_DATABASE_URL } : undefined,
    tienda: e.TIENDA_DATABASE_URL ? { databaseUrl: e.TIENDA_DATABASE_URL } : undefined,
    trabajo: e.TRABAJO_DATABASE_URL
      ? {
          databaseUrl: e.TRABAJO_DATABASE_URL,
          employerPasskeyRequired: e.EMPLOYER_PASSKEY_REQUIRED
            ? e.EMPLOYER_PASSKEY_REQUIRED === 'true'
            : e.NODE_ENV === 'production',
        }
      : undefined,
    email: emailConfig(e),
    apns: apnsConfig(e),
    google: googleConfig(e),
    sms: smsConfig(e),
    s3: s3Config(e),
    devBlobDir: e.DEV_BLOB_DIR,
    stripe: stripeConfig(e),
    livekit: liveKitConfig(e),
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
