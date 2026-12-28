import { z } from 'zod';
import { IdSchema, IsoDateSchema, IsoDateTimeSchema, lineText } from './common';
import { PublicProfileSchema } from './identity';

/**
 * Banco y Cartera (BAN). Los importes viajan siempre en céntimos enteros de euro y toda operación
 * de dinero lleva una clave de idempotencia: repetirla no mueve el dinero dos veces.
 */

/** Tope por operación en el banco simulado: 10.000 €. */
export const MONEY_MAX_CENTS = 1_000_000;
/**
 * Topes de lo que una cuenta puede enviar a otras personas y a otros bancos (SEG-72): 3.000 € en
 * 24 horas y 10.000 € en 30 días. Son los de partida; el servidor puede cambiarlos sin tocar código
 * (`BANK_DAILY_LIMIT_CENTS`, `BANK_MONTHLY_LIMIT_CENTS`). Las nóminas y los turnos no cuentan en ellos:
 * tienen el suyo, 10.000 € en 24 horas (`BANK_PAYROLL_LIMIT_CENTS`).
 */
export const SPENDING_LIMITS = {
  dailyCents: 300_000,
  monthlyCents: 1_000_000,
  payrollCents: 1_000_000,
} as const;
export interface SpendingLimits {
  dailyCents: number;
  monthlyCents: number;
  /** Lo pagado en nóminas y turnos en 24 horas. */
  payrollCents: number;
}
/**
 * Días desde que se abre la cuenta hasta que puede transferir a otros bancos (SEG-72): quien
 * roba una cuenta recién abierta no puede vaciarla fuera el mismo día. El servidor puede cambiarlo
 * sin tocar código (`BANK_EXTERIOR_WAIT_DAYS`; 0 lo quita).
 */
export const EXTERIOR_WAIT_DAYS = 7;
export const CentsSchema = z.number().int().min(1).max(MONEY_MAX_CENTS);
/** Clave única que el móvil genera una vez por operación y repite en los reintentos. */
export const IdempotencyKeySchema = z.uuid();
export const CONCEPT_MAX = 140;
export const ConceptSchema = lineText(CONCEPT_MAX);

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
    /** Con una medida de moderación no se paga a nadie, pero el dinero se puede llevar a otro banco. */
    restricted: z.literal(true).optional(),
    /** Entidad simulada: no hay dinero real y se pueden simular compras con tarjeta. */
    sandbox: z.boolean(),
  })
  .strict();
export type BankStatus = z.infer<typeof BankStatusSchema>;

export const TOPUP_SOURCES = ['tarjeta', 'monedero'] as const;
export const TopupSourceSchema = z.enum(TOPUP_SOURCES);
export type TopupSource = z.infer<typeof TopupSourceSchema>;

/**
 * `hucha` mueve dinero entre la cuenta y una hucha propia; `tarjeta` es una compra o un cajero;
 * `compra` es un pago dentro de LUMEN (un pedido de Comida, BAN-38) y `reembolso`, su devolución;
 * `transferencia` va a un IBAN (BAN-10).
 */
export const MOVEMENT_KINDS = [
  'recarga',
  'pago',
  'hucha',
  'tarjeta',
  'compra',
  'reembolso',
  'transferencia',
  'liquidacion',
  'nomina',
  'cashback',
  'recibo',
] as const;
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
    /** Texto libre de un pago; el nombre de la hucha, del comercio o del beneficiario en los demás. */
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
  .object({
    cursor: IdSchema.optional(),
    filter: MovementFilterSchema.default('todo'),
    /** Parte del concepto, del comercio o del nombre de la otra persona. */
    q: z.string().trim().max(40).optional(),
  })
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

/** Peticiones sin contestar que una persona puede tener a la vez con otra. */
export const PENDING_REQUESTS_MAX = 5;
/** Y las que puede hacerle en un día, aunque las retire o se las rechacen. */
export const REQUESTS_PER_DAY_MAX = 10;
/** Pedir dinero a alguien (BAN-09, m-ban-cobrar). */
export const MoneyRequestCreateSchema = z
  .object({
    from: IdSchema,
    amountCents: CentsSchema,
    concept: ConceptSchema,
    /** Repetir la clave devuelve la petición que ya se hizo. */
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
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

/** Huchas (BAN-13, m-ban-huchas): subcuentas propias para apartar dinero. */
export const POT_NAME_MAX = 40;
export const POTS_MAX = 20;
export const PotCreateSchema = z
  .object({
    name: lineText(POT_NAME_MAX, 1),
    /** Objetivo de ahorro, si lo hay. */
    goalCents: CentsSchema.nullable(),
    idempotencyKey: IdSchema.optional(),
  })
  .strict();
export type PotCreate = z.infer<typeof PotCreateSchema>;

export const PotSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    goalCents: z.number().int().nullable(),
    balanceCents: z.number().int(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type Pot = z.infer<typeof PotSchema>;

export const PotListSchema = z
  .object({ pots: z.array(PotSchema), totalCents: z.number().int() })
  .strict();
export type PotList = z.infer<typeof PotListSchema>;

/** Meter dinero en una hucha o sacarlo de ella. */
export const PotMoveSchema = z
  .object({ amountCents: CentsSchema, idempotencyKey: IdempotencyKeySchema })
  .strict();
export type PotMove = z.infer<typeof PotMoveSchema>;

/** Tarjetas (BAN-03 a BAN-06, BAN-42, BAN-44). */
export const CARD_KINDS = ['virtual', 'desechable', 'fisica'] as const;
export const CardKindSchema = z.enum(CARD_KINDS);
export type CardKind = z.infer<typeof CardKindSchema>;

/** `pedida`: tarjeta física de camino, aún sin activar. */
export const CARD_STATUSES = ['activa', 'congelada', 'pedida', 'cancelada'] as const;
export const CardStatusSchema = z.enum(CARD_STATUSES);
export type CardStatus = z.infer<typeof CardStatusSchema>;

/** Categorías de comercio que se pueden bloquear (BAN-42). */
export const CARD_CATEGORIES = ['juego', 'adultos', 'cripto'] as const;
export const CardCategorySchema = z.enum(CARD_CATEGORIES);
export type CardCategory = z.infer<typeof CardCategorySchema>;

export const CARD_LIMIT_DEFAULT_CENTS = 150_000;
export const CARD_LIMIT_OPTIONS_CENTS = [50_000, 150_000, 300_000, 500_000] as const;
export const DISPOSABLE_CARDS_MAX = 5;

/** Controles de una tarjeta (BAN-06, m-ban-tarjeta). */
export const CardControlsSchema = z
  .object({
    online: z.boolean(),
    contactless: z.boolean(),
    abroad: z.boolean(),
    atm: z.boolean(),
    monthlyLimitCents: z.number().int().min(0).max(MONEY_MAX_CENTS),
    blockedCategories: z.array(CardCategorySchema).max(CARD_CATEGORIES.length),
  })
  .strict();
export type CardControls = z.infer<typeof CardControlsSchema>;

export const CardSchema = z
  .object({
    id: IdSchema,
    kind: CardKindSchema,
    status: CardStatusSchema,
    last4: z.string().regex(/^\d{4}$/),
    /** Caducidad, `MM/AA`. */
    expiry: z.string(),
    /** Nombre impreso en la tarjeta. */
    holder: z.string(),
    controls: CardControlsSchema,
    spentThisMonthCents: z.number().int(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type Card = z.infer<typeof CardSchema>;

export const CardListSchema = z.object({ cards: z.array(CardSchema) }).strict();
export type CardList = z.infer<typeof CardListSchema>;

/** Crear una tarjeta virtual o una desechable de un solo uso (BAN-03, BAN-05). */
export const CardCreateSchema = z.object({ kind: z.enum(['virtual', 'desechable']) }).strict();
export type CardCreate = z.infer<typeof CardCreateSchema>;

export const CARD_NAME_MAX = 26;
/** Pedir la tarjeta física (BAN-04, m-ban-tarjeta-fisica). */
export const PhysicalCardOrderSchema = z
  .object({
    nameOnCard: lineText(CARD_NAME_MAX, 2),
    address: lineText(200, 5),
  })
  .strict();
export type PhysicalCardOrder = z.infer<typeof PhysicalCardOrderSchema>;

/** Congelar o descongelar y cambiar controles: solo viaja lo que cambia. */
export const CardUpdateSchema = z
  .object({ frozen: z.boolean().optional(), controls: CardControlsSchema.partial().optional() })
  .strict();
export type CardUpdate = z.infer<typeof CardUpdateSchema>;

/** Datos completos de la tarjeta, que solo se piden al pulsar «Ver datos» y nunca se guardan. */
export const CardDetailsSchema = z
  .object({ pan: z.string(), expiry: z.string(), cvv: z.string() })
  .strict();
export type CardDetails = z.infer<typeof CardDetailsSchema>;

export const CARD_CHANNELS = ['online', 'contactless', 'cajero'] as const;
export const CardChannelSchema = z.enum(CARD_CHANNELS);
export type CardChannel = z.infer<typeof CardChannelSchema>;

const MerchantNameSchema = lineText(60, 1);

/** Comercios bloqueados (BAN-07): sus cobros con tarjeta se rechazan. */
export const MERCHANT_BLOCKS_MAX = 50;
export const MerchantBlockSchema = z.object({ merchant: MerchantNameSchema }).strict();
export type MerchantBlock = z.infer<typeof MerchantBlockSchema>;
export const BlockedMerchantSchema = z
  .object({ merchant: z.string(), since: IsoDateTimeSchema })
  .strict();
export type BlockedMerchant = z.infer<typeof BlockedMerchantSchema>;
export const BlockedMerchantListSchema = z
  .object({ merchants: z.array(BlockedMerchantSchema) })
  .strict();
export type BlockedMerchantList = z.infer<typeof BlockedMerchantListSchema>;

/** Por qué se rechazó una compra con tarjeta. */
export const CARD_DECLINE_REASONS = [
  'inactiva',
  'cancelada',
  'congelada',
  'caducada',
  'canal',
  'extranjero',
  'categoria',
  'limite',
  'comercio',
  'saldo',
  'seguridad',
] as const;
export const CardDeclineReasonSchema = z.enum(CARD_DECLINE_REASONS);
export type CardDeclineReason = z.infer<typeof CardDeclineReasonSchema>;

/** Una compra rechazada (BAN-06): también avisa de que alguien prueba una tarjeta robada. */
export const CardDeclineSchema = z
  .object({
    id: IdSchema,
    merchant: z.string(),
    amountCents: z.number().int(),
    channel: CardChannelSchema,
    reason: CardDeclineReasonSchema,
    at: IsoDateTimeSchema,
  })
  .strict();
export type CardDecline = z.infer<typeof CardDeclineSchema>;
export const CardDeclineListSchema = z.object({ declines: z.array(CardDeclineSchema) }).strict();
export type CardDeclineList = z.infer<typeof CardDeclineListSchema>;

/** Una compra con tarjeta tal como la manda la red de tarjetas; en el banco simulado, la app. */
export const CardPurchaseSchema = z
  .object({
    amountCents: CentsSchema,
    merchant: MerchantNameSchema,
    channel: CardChannelSchema,
    abroad: z.boolean(),
    category: CardCategorySchema.nullable(),
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();
export type CardPurchase = z.infer<typeof CardPurchaseSchema>;

/** Cobro de un pilar a la cuenta de una persona (BAN-38): lo que cuesta y a qué comercio. */
export interface MerchantCharge {
  amountCents: number;
  /** Nombre del comercio, tal como saldrá en los movimientos. */
  merchant: string;
  idempotencyKey: string;
  /** Lo que cuenta para el cashback, si no es todo: de la Tienda, los productos sin el envío. */
  rewardCents?: number;
}

/** Liquidación a un comercio de lo que LUMEN cobró por él (COM-29). */
export interface MerchantPayout {
  amountCents: number;
  /** Nombre del comercio, tal como saldrá en los movimientos de quien cobra. */
  merchant: string;
  /** Comisión de LUMEN por ese cobro, que se aparta en el mismo momento. */
  feeCents?: number;
  idempotencyKey: string;
}

/** Devolución total o parcial de un cobro anterior. */
export interface MerchantRefund {
  /** Movimiento del cobro que se devuelve. */
  movementId: string;
  amountCents: number;
  idempotencyKey: string;
  /** Lo que deja de contar para el cashback; sin él, lo mismo que contó el cobro. */
  rewardCents?: number;
}

/** Transferencia a un IBAN (BAN-10, m-ban-transferir). El IBAN viaja sin espacios y en mayúsculas. */
export const BENEFICIARY_NAME_MAX = 70;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;
/** Un IBAN español tiene siempre 24 caracteres. */
const SPANISH_IBAN = /^ES\d{22}$/;

/** Comprueba la forma y los dígitos de control de un IBAN sin espacios (módulo 97, ISO 13616). */
export function isValidIban(iban: string): boolean {
  if (!IBAN.test(iban) || (iban.startsWith('ES') && !SPANISH_IBAN.test(iban))) return false;
  const digits = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, (letter) =>
    String(letter.charCodeAt(0) - 55),
  );
  return [...digits].reduce((rest, digit) => (rest * 10 + Number(digit)) % 97, 0) === 1;
}

export const IbanSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, '').toUpperCase())
  .pipe(z.string().refine(isValidIban));
export const SepaTransferCreateSchema = z
  .object({
    iban: IbanSchema,
    beneficiary: lineText(BENEFICIARY_NAME_MAX, 2),
    amountCents: CentsSchema,
    concept: ConceptSchema,
    /** Inmediata: llega en segundos. La ordinaria, el siguiente día hábil. */
    instant: z.boolean(),
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();
export type SepaTransferCreate = z.infer<typeof SepaTransferCreateSchema>;

/**
 * Comprobación previa de una transferencia: si el nombre es el del titular del IBAN y desde cuándo
 * se puede enviar a otros bancos. Nunca dice el nombre de verdad.
 */
export const TransferCheckSchema = SepaTransferCreateSchema.pick({ iban: true, beneficiary: true });
export type TransferCheck = z.infer<typeof TransferCheckSchema>;
export const PAYEE_NAME_MATCHES = ['coincide', 'no-coincide', 'sin-comprobar'] as const;
export const TransferCheckResultSchema = z
  .object({
    name: z.enum(PAYEE_NAME_MATCHES),
    /** Primer día en que esta cuenta puede transferir a ese banco; `null` si ya puede. */
    availableOn: IsoDateSchema.nullable(),
  })
  .strict();
export type TransferCheckResult = z.infer<typeof TransferCheckResultSchema>;

/** A quién ya se ha transferido: para no volver a teclear el IBAN. */
export const BeneficiarySchema = z.object({ iban: z.string(), name: z.string() }).strict();
export type Beneficiary = z.infer<typeof BeneficiarySchema>;
export const BeneficiaryListSchema = z
  .object({ beneficiaries: z.array(BeneficiarySchema) })
  .strict();
export type BeneficiaryList = z.infer<typeof BeneficiaryListSchema>;

/** Dividir un gasto (BAN-12): a partes iguales entre quien paga y las personas elegidas. */
export const SPLIT_PEOPLE_MAX = 10;
export const SplitCreateSchema = z
  .object({
    totalCents: CentsSchema,
    concept: lineText(CONCEPT_MAX, 1),
    /** Con quién se reparte, sin contar a quien lo crea. */
    people: z.array(IdSchema).min(1).max(SPLIT_PEOPLE_MAX),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .strict()
  .refine((split) => new Set(split.people).size === split.people.length, { path: ['people'] });
export type SplitCreate = z.infer<typeof SplitCreateSchema>;

export const SplitSchema = z
  .object({
    id: IdSchema,
    concept: z.string(),
    totalCents: z.number().int(),
    /** Lo que se pide a cada persona; el pico de céntimos lo asume quien divide. */
    shareCents: z.number().int(),
    shares: z.array(
      z.object({ person: PublicProfileSchema, status: MoneyRequestStatusSchema }).strict(),
    ),
    /** Cómo están las partes de quien ya no tiene cuenta activa; solo va si hay alguna. */
    unnamed: z.array(MoneyRequestStatusSchema).optional(),
    at: IsoDateTimeSchema,
  })
  .strict();
export type Split = z.infer<typeof SplitSchema>;
export const SplitListSchema = z.object({ splits: z.array(SplitSchema) }).strict();
export type SplitList = z.infer<typeof SplitListSchema>;

/** Resumen de un mes (BAN-20, BAN-35): gastos por tipo, presupuesto y extracto. Mes `AAAA-MM` en hora de España. */
export const MonthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
export const MonthQuerySchema = z.object({ month: MonthSchema }).strict();
export type MonthQuery = z.infer<typeof MonthQuerySchema>;

export const BudgetSchema = z.object({ limitCents: CentsSchema.nullable() }).strict();
export type Budget = z.infer<typeof BudgetSchema>;
/** A partir de esta parte del presupuesto la app avisa. */
export const BUDGET_WARNING_RATIO = 0.8;

export const MonthSummarySchema = z
  .object({
    month: MonthSchema,
    spentCents: z.number().int(),
    receivedCents: z.number().int(),
    /** Gasto por tipo de movimiento, de mayor a menor. */
    byKind: z.array(z.object({ kind: MovementKindSchema, cents: z.number().int() }).strict()),
    /** Presupuesto mensual de gasto, si se ha puesto uno. */
    budgetCents: z.number().int().nullable(),
  })
  .strict();
export type MonthSummary = z.infer<typeof MonthSummarySchema>;

export const StatementSchema = z
  .object({
    month: MonthSchema,
    iban: z.string(),
    openingCents: z.number().int(),
    closingCents: z.number().int(),
    movements: z.array(MovementSchema),
  })
  .strict();
export type Statement = z.infer<typeof StatementSchema>;

/** Cada cuánto se repite un pago programado (BAN-40). */
export const SCHEDULE_PERIODS = ['una-vez', 'semanal', 'mensual'] as const;
export const SchedulePeriodSchema = z.enum(SCHEDULE_PERIODS);
export type SchedulePeriod = z.infer<typeof SchedulePeriodSchema>;
export const SCHEDULED_PAYMENTS_MAX = 20;
/** Un pago no se programa a más de un año vista. */
export const SCHEDULE_AHEAD_DAYS = 366;

/** Programar un pago a otra persona: con fecha futura o periódico (BAN-40). */
export const ScheduledPaymentCreateSchema = z
  .object({
    to: IdSchema,
    amountCents: CentsSchema,
    concept: ConceptSchema,
    every: SchedulePeriodSchema,
    /** Día del primer pago, de mañana en adelante. */
    startsOn: IsoDateSchema,
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .strict();
export type ScheduledPaymentCreate = z.infer<typeof ScheduledPaymentCreateSchema>;

export const ScheduledPaymentSchema = z
  .object({
    id: IdSchema,
    /** `null` si la otra persona ya no tiene cuenta activa. */
    person: PublicProfileSchema.nullable(),
    amountCents: z.number().int(),
    concept: z.string(),
    every: SchedulePeriodSchema,
    nextOn: IsoDateSchema,
    /** El último intento no se pudo cobrar (sin saldo o sin cuenta de destino). */
    lastFailed: z.boolean(),
    /** Era de una sola vez y no se pudo hacer: ya no se volverá a intentar. */
    ended: z.literal(true).optional(),
  })
  .strict();
export type ScheduledPayment = z.infer<typeof ScheduledPaymentSchema>;
export const ScheduledPaymentListSchema = z
  .object({ scheduled: z.array(ScheduledPaymentSchema) })
  .strict();
export type ScheduledPaymentList = z.infer<typeof ScheduledPaymentListSchema>;

/** Un pago con tarjeta que se repite (BAN-08): se detecta por comercio, importe y ritmo. */
export const SubscriptionSchema = z
  .object({
    merchant: z.string(),
    amountCents: z.number().int(),
    /** Lo que cobraba antes, si el último cargo ha cambiado de precio. */
    previousCents: z.number().int().optional(),
    every: z.enum(['semanal', 'mensual']),
    lastAt: IsoDateTimeSchema,
    nextOn: IsoDateSchema,
    yearlyCents: z.number().int(),
    /** El comercio está bloqueado: el próximo cargo se rechazará (BAN-07). */
    blocked: z.boolean(),
  })
  .strict();
export type Subscription = z.infer<typeof SubscriptionSchema>;
export const SubscriptionListSchema = z
  .object({ subscriptions: z.array(SubscriptionSchema), yearlyCents: z.number().int() })
  .strict();
export type SubscriptionList = z.infer<typeof SubscriptionListSchema>;

/** Motivos para reclamar un cargo de tarjeta (BAN-33). */
export const DISPUTE_REASONS = ['no-reconozco', 'no-recibido', 'importe', 'duplicado'] as const;
export const DisputeReasonSchema = z.enum(DISPUTE_REASONS);
export type DisputeReason = z.infer<typeof DisputeReasonSchema>;
export const DISPUTE_STATUSES = ['abierta', 'aceptada', 'rechazada'] as const;
export const DisputeStatusSchema = z.enum(DISPUTE_STATUSES);
export type DisputeStatus = z.infer<typeof DisputeStatusSchema>;
export const DISPUTE_DETAILS_MAX = 500;
/** Un cargo se reclama hasta 120 días después. */
export const DISPUTE_WINDOW_DAYS = 120;

export const DisputeCreateSchema = z
  .object({ reason: DisputeReasonSchema, details: z.string().trim().max(DISPUTE_DETAILS_MAX) })
  .strict();
export type DisputeCreate = z.infer<typeof DisputeCreateSchema>;

export const DisputeSchema = z
  .object({
    id: IdSchema,
    movementId: IdSchema,
    merchant: z.string(),
    amountCents: z.number().int(),
    reason: DisputeReasonSchema,
    status: DisputeStatusSchema,
    at: IsoDateTimeSchema,
  })
  .strict();
export type Dispute = z.infer<typeof DisputeSchema>;
export const DisputeListSchema = z.object({ disputes: z.array(DisputeSchema) }).strict();
export type DisputeList = z.infer<typeof DisputeListSchema>;

/** Lo que solo se ve al abrir un movimiento (BAN-02): su transferencia, reclamación o devolución. */
export const MovementDetailsSchema = z
  .object({
    /** Datos de una transferencia enviada; quien la recibe no los ve. */
    transfer: z
      .object({
        iban: z.string(),
        concept: z.string(),
        instant: z.boolean(),
        /** Día en que llega una ordinaria a otro banco; `null` si ya ha llegado. */
        arrivesOn: IsoDateSchema.nullable(),
      })
      .strict()
      .nullable(),
    dispute: DisputeSchema.nullable(),
    /** El comercio del cargo está bloqueado (BAN-07). */
    merchantBlocked: z.boolean(),
    /** De un recibo: si se ha devuelto o aún se puede. */
    debit: z.object({ returned: z.boolean(), returnable: z.boolean() }).strict().nullable(),
    /** Lo ya devuelto de una compra en otro pilar; solo va si se ha devuelto algo. */
    refundedCents: z.number().int().optional(),
  })
  .strict();
export type MovementDetails = z.infer<typeof MovementDetailsSchema>;

/**
 * De dónde sale un movimiento (R8A-07): un pedido, los pedidos de una compra en varias tiendas o lo
 * que cobra quien vende. En las ventas de Comida `id` es el restaurante.
 */
export const MovementPlaceSchema = z
  .object({
    pillar: z.enum(['comida', 'tienda']),
    kind: z.enum(['pedido', 'pedidos', 'ventas']),
    id: IdSchema.nullable(),
  })
  .strict();
export type MovementPlace = z.infer<typeof MovementPlaceSchema>;
export const MovementOriginSchema = z
  .object({
    /** En una devolución, el cargo que se devuelve. */
    chargeId: IdSchema.nullable(),
    place: MovementPlaceSchema.nullable(),
  })
  .strict();
export type MovementOrigin = z.infer<typeof MovementOriginSchema>;

/**
 * Lo que hay hecho con la clave de una compra (R9B-01): tras un corte, la app lo pregunta antes de
 * pagar un carrito que ya no es igual. Sin pedidos, aquella compra no llegó.
 */
export const PlacedPurchaseSchema = z.object({ orderIds: z.array(IdSchema) }).strict();
export type PlacedPurchase = z.infer<typeof PlacedPurchaseSchema>;

/** Lo que queda de los topes de salida (SEG-72) y desde cuándo se podrá sacar más. */
export const AllowanceSchema = z
  .object({ leftCents: z.number().int().min(0), moreAt: z.iso.datetime().nullable() })
  .strict();
export type Allowance = z.infer<typeof AllowanceSchema>;

/** Cashback (BAN-21): un porcentaje de lo pagado en los pilares, cuando ya no admite devolución. */
export const CASHBACK_PERCENT = 1;
/** Horas que espera un cobro de Comida antes de dar cashback: pasado ese plazo ya no se devuelve. */
export const CASHBACK_MATURITY_HOURS = 72;
/** Días que espera cualquier otro cobro: en la Tienda, envío, entrega y plazo de devolución. */
export const CASHBACK_SHOP_MATURITY_DAYS = 60;
export const CashbackSchema = z
  .object({ pendingCents: z.number().int(), earnedCents: z.number().int() })
  .strict();
export type Cashback = z.infer<typeof CashbackSchema>;
export const CashbackClaimSchema = z.object({ idempotencyKey: IdempotencyKeySchema }).strict();
export type CashbackClaim = z.infer<typeof CashbackClaimSchema>;

/**
 * Detección de fraude (BAN-32): varios envíos seguidos a personas a las que nunca se había pagado
 * es el patrón de una cuenta robada o de un engaño. Al cuarto destinatario nuevo en diez minutos
 * los envíos se paran media hora, o hasta que la persona confirme que ha sido ella.
 */
export const FRAUD_NEW_PAYEES_MAX = 3;
export const FRAUD_WINDOW_MINUTES = 10;
export const FRAUD_HOLD_MINUTES = 30;
/** Desde cuánto se avisa a quien paga de lo enviado a alguien nuevo. */
export const NEW_PAYEE_NOTICE_CENTS = 10_000;
/** Minutos durante los que la app confirma que una llamada es de LUMEN (BAN-31). */
export const STAFF_CALL_MINUTES = 10;

/** Estado de seguridad de la cuenta: envíos parados y llamada en curso del equipo de LUMEN. */
export const BankSecuritySchema = z
  .object({
    /** Hasta cuándo están parados los envíos; `null` si no lo están. */
    heldUntil: IsoDateTimeSchema.nullable(),
    /** Desde cuándo te está llamando el equipo de LUMEN; `null` si nadie de LUMEN te llama. */
    staffCallSince: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type BankSecurity = z.infer<typeof BankSecuritySchema>;

/**
 * Recibos domiciliados (BAN-39). Un recibo se puede devolver sin dar motivo durante ocho semanas,
 * como en los adeudos SEPA básicos; a quien se le quita el permiso no vuelve a cobrar.
 */
export const DEBIT_RETURN_DAYS = 56;
const CreditorSchema = lineText(60, 2);

/** Permiso dado a una empresa para pasar recibos a la cuenta. */
export const MandateSchema = z
  .object({ id: IdSchema, creditor: z.string(), allowed: z.boolean(), since: IsoDateTimeSchema })
  .strict();
export type Mandate = z.infer<typeof MandateSchema>;

export const DirectDebitSchema = z
  .object({
    /** El movimiento del recibo. */
    id: IdSchema,
    creditor: z.string(),
    amountCents: z.number().int().positive(),
    at: IsoDateTimeSchema,
    returned: z.boolean(),
    /** Aún se puede devolver: no se ha devuelto y está en plazo. */
    returnable: z.boolean(),
  })
  .strict();
export type DirectDebit = z.infer<typeof DirectDebitSchema>;

export const DirectDebitListSchema = z
  .object({ mandates: z.array(MandateSchema), debits: z.array(DirectDebitSchema) })
  .strict();
export type DirectDebitList = z.infer<typeof DirectDebitListSchema>;

export const MandateUpdateSchema = z.object({ allowed: z.boolean() }).strict();
export type MandateUpdate = z.infer<typeof MandateUpdateSchema>;

export const DebitReturnSchema = z.object({ idempotencyKey: IdempotencyKeySchema }).strict();
export type DebitReturn = z.infer<typeof DebitReturnSchema>;

/** Recibo de prueba que pasa una empresa. Solo existe con el banco simulado. */
export const SimulatedDebitSchema = z
  .object({
    creditor: CreditorSchema,
    amountCents: CentsSchema,
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();
export type SimulatedDebit = z.infer<typeof SimulatedDebitSchema>;
