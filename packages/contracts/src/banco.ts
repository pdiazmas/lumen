import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { PublicProfileSchema } from './identity';

/**
 * Banco y Cartera (BAN). Los importes viajan siempre en céntimos enteros de euro y toda operación
 * de dinero lleva una clave de idempotencia: repetirla no mueve el dinero dos veces.
 */

/** Tope por operación en el banco simulado: 10.000 €. */
export const MONEY_MAX_CENTS = 1_000_000;
export const CentsSchema = z.number().int().min(1).max(MONEY_MAX_CENTS);
/** Clave única que el móvil genera una vez por operación y repite en los reintentos. */
export const IdempotencyKeySchema = z.uuid();
export const CONCEPT_MAX = 140;
export const ConceptSchema = z.string().trim().max(CONCEPT_MAX);

export const EMPLOYMENT_STATUSES = [
  'empleado',
  'autonomo',
  'estudiante',
  'desempleado',
  'jubilado',
  'otro',
] as const;
export const EmploymentStatusSchema = z.enum(EMPLOYMENT_STATUSES);
export type EmploymentStatus = z.infer<typeof EmploymentStatusSchema>;

/** Abrir la cuenta (BAN-01, m-ban-abrir): lo que falta tras la verificación de identidad. */
export const BankAccountOpenSchema = z
  .object({
    address: z.string().trim().min(5).max(200),
    employment: EmploymentStatusSchema,
    /** Contrato de la cuenta y tabla de comisiones (BAN-45). */
    acceptTerms: z.literal(true),
  })
  .strict();
export type BankAccountOpen = z.infer<typeof BankAccountOpenSchema>;

export const BankAccountSchema = z
  .object({
    iban: z.string(),
    balanceCents: z.number().int(),
    /** Lo que ha entrado menos lo que ha salido en los últimos siete días. */
    weekDeltaCents: z.number().int(),
    openedAt: IsoDateTimeSchema,
  })
  .strict();
export type BankAccount = z.infer<typeof BankAccountSchema>;

export const BankStatusSchema = z
  .object({
    account: BankAccountSchema.nullable(),
    /** Sin identidad verificada no se puede abrir la cuenta (NUC-06). */
    verified: z.boolean(),
  })
  .strict();
export type BankStatus = z.infer<typeof BankStatusSchema>;

export const TOPUP_SOURCES = ['tarjeta', 'monedero'] as const;
export const TopupSourceSchema = z.enum(TOPUP_SOURCES);
export type TopupSource = z.infer<typeof TopupSourceSchema>;

export const MOVEMENT_KINDS = ['recarga', 'pago'] as const;
export const MovementKindSchema = z.enum(MOVEMENT_KINDS);
export type MovementKind = z.infer<typeof MovementKindSchema>;

/** Un movimiento visto por una de sus dos partes (BAN-02). */
export const MovementSchema = z
  .object({
    id: IdSchema,
    kind: MovementKindSchema,
    /** Con signo: positivo si entra en la cuenta, negativo si sale. */
    amountCents: z.number().int(),
    /** La otra persona en un pago entre usuarios; `null` si ya no tiene cuenta activa. */
    counterparty: PublicProfileSchema.nullable(),
    /** De dónde vino una recarga. */
    source: TopupSourceSchema.nullable(),
    concept: z.string(),
    reference: z.string(),
    at: IsoDateTimeSchema,
  })
  .strict();
export type Movement = z.infer<typeof MovementSchema>;

export const MOVEMENT_FILTERS = ['todo', 'gastos', 'ingresos', 'personas'] as const;
export const MovementFilterSchema = z.enum(MOVEMENT_FILTERS);
export type MovementFilter = z.infer<typeof MovementFilterSchema>;

export const MovementQuerySchema = z
  .object({ cursor: IdSchema.optional(), filter: MovementFilterSchema.default('todo') })
  .strict();
export type MovementQuery = z.infer<typeof MovementQuerySchema>;

export const MovementPageSchema = z
  .object({ movements: z.array(MovementSchema), next: z.string().nullable() })
  .strict();
export type MovementPage = z.infer<typeof MovementPageSchema>;

/** Recargar la cuenta (BAN-11, m-ban-recargar). */
export const TopupCreateSchema = z
  .object({
    amountCents: CentsSchema,
    source: TopupSourceSchema,
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();
export type TopupCreate = z.infer<typeof TopupCreateSchema>;

/** Enviar dinero a otra persona de LUMEN (BAN-09). */
export const PaymentCreateSchema = z
  .object({
    to: IdSchema,
    amountCents: CentsSchema,
    concept: ConceptSchema,
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();
export type PaymentCreate = z.infer<typeof PaymentCreateSchema>;

export const PayeeQuerySchema = z.object({ q: z.string().trim().max(40).optional() }).strict();
export type PayeeQuery = z.infer<typeof PayeeQuerySchema>;

/** A quién se puede enviar o pedir: gente reciente y resultados de la búsqueda (m-ban-enviar). */
export const PayeesSchema = z
  .object({ recent: z.array(PublicProfileSchema), results: z.array(PublicProfileSchema) })
  .strict();
export type Payees = z.infer<typeof PayeesSchema>;

export const PayeeSchema = z
  .object({
    person: PublicProfileSchema,
    /** Primera vez que le pagas: la confirmación lo avisa (m-ban-confirmar). */
    firstTime: z.boolean(),
  })
  .strict();
export type Payee = z.infer<typeof PayeeSchema>;

export const MONEY_REQUEST_STATUSES = ['pendiente', 'pagada', 'rechazada', 'cancelada'] as const;
export const MoneyRequestStatusSchema = z.enum(MONEY_REQUEST_STATUSES);
export type MoneyRequestStatus = z.infer<typeof MoneyRequestStatusSchema>;

/** Pedir dinero a alguien (BAN-09, m-ban-cobrar). */
export const MoneyRequestCreateSchema = z
  .object({ from: IdSchema, amountCents: CentsSchema, concept: ConceptSchema })
  .strict();
export type MoneyRequestCreate = z.infer<typeof MoneyRequestCreateSchema>;

export const MoneyRequestSchema = z
  .object({
    id: IdSchema,
    /** La otra persona: a quién se lo pides o quién te lo pide. */
    person: PublicProfileSchema,
    /** `true` si la petición la has hecho tú. */
    mine: z.boolean(),
    amountCents: z.number().int(),
    concept: z.string(),
    status: MoneyRequestStatusSchema,
    at: IsoDateTimeSchema,
  })
  .strict();
export type MoneyRequest = z.infer<typeof MoneyRequestSchema>;

export const MoneyRequestListSchema = z.object({ requests: z.array(MoneyRequestSchema) }).strict();
export type MoneyRequestList = z.infer<typeof MoneyRequestListSchema>;

export const MoneyRequestPaySchema = z.object({ idempotencyKey: IdempotencyKeySchema }).strict();
export type MoneyRequestPay = z.infer<typeof MoneyRequestPaySchema>;
