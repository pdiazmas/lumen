import { z } from 'zod';
import { CentsSchema, IdempotencyKeySchema } from './banco';
import { BusinessSchema, FoodBusinessInputSchema } from './business';
import {
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  RatingSummarySchema,
  StarsSchema,
  optionalNote,
  optionalText,
  visibleText,
} from './common';
import { PublicProfileSchema } from './identity';

/**
 * Comida (COM): restaurantes, carta con alérgenos, pedidos a domicilio o para recoger y su
 * seguimiento. Los precios los pone siempre el servidor: el móvil solo dice qué platos y cuántos.
 */

export const CUISINES = [
  'catalana',
  'japonesa',
  'brasa',
  'vegana',
  'italiana',
  'mediterranea',
] as const;
export const CuisineSchema = z.enum(CUISINES);
export type Cuisine = z.infer<typeof CuisineSchema>;

/** Los catorce alérgenos de declaración obligatoria (Reglamento UE 1169/2011, COM-23). */
export const ALLERGENS = [
  'gluten',
  'crustaceos',
  'huevos',
  'pescado',
  'cacahuetes',
  'soja',
  'lacteos',
  'frutos-secos',
  'apio',
  'mostaza',
  'sesamo',
  'sulfitos',
  'altramuces',
  'moluscos',
] as const;
export const AllergenSchema = z.enum(ALLERGENS);
export type Allergen = z.infer<typeof AllergenSchema>;

export const DIETS = ['vegano', 'vegetariano', 'sin-gluten'] as const;
export const DietSchema = z.enum(DIETS);
export type Diet = z.infer<typeof DietSchema>;

/** Alérgenos que desmienten una dieta: un plato con pescado no es vegetariano (COM-23). */
const DIET_CLASHES: Record<Diet, readonly Allergen[]> = {
  vegano: ['lacteos', 'huevos', 'pescado', 'crustaceos', 'moluscos'],
  vegetariano: ['pescado', 'crustaceos', 'moluscos'],
  'sin-gluten': ['gluten'],
};
/**
 * Dietas que no casan con los alérgenos declarados. Las trazas solo cuentan para «sin gluten», que
 * es una cuestión de salud: vegano y vegetariano hablan de los ingredientes.
 */
export const dietClashes = (dish: {
  allergens: readonly Allergen[];
  traces: readonly Allergen[];
  diets: readonly Diet[];
}): Diet[] =>
  dish.diets.filter((diet) =>
    [...dish.allergens, ...(diet === 'sin-gluten' ? dish.traces : [])].some((item) =>
      DIET_CLASHES[diet].includes(item),
    ),
  );

export const ORDER_MODES = ['domicilio', 'recoger'] as const;
export const OrderModeSchema = z.enum(ORDER_MODES);
export type OrderMode = z.infer<typeof OrderModeSchema>;

export const PRICE_LEVELS = [1, 2, 3] as const;
export const PriceLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type PriceLevel = z.infer<typeof PriceLevelSchema>;

/** Descuento máximo que un restaurante puede ofrecer por reservar (COM-19). */
export const BOOKING_DISCOUNT_MAX = 50;

/** Un restaurante en una lista (m-com-inicio, m-com-buscar; COM-02). */
export const RestaurantCardSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    cuisine: CuisineSchema,
    priceLevel: PriceLevelSchema,
    /** Minutos de cocina; a domicilio se suma el reparto. */
    prepMinutes: z.number().int(),
    deliveryFeeCents: z.number().int(),
    delivery: z.boolean(),
    pickup: z.boolean(),
    open: z.boolean(),
    /** Hora de cierre de hoy en la hora local del restaurante, `HH:MM`. */
    closesAt: z.string(),
    /**
     * Hora a la que abre, igual que `closesAt` si no cierra nunca. Falta si el restaurante ha dejado
     * de aceptar pedidos en su horario: no se sabe cuándo vuelve.
     */
    opensAt: z.string().optional(),
    /** Media de las reseñas de clientes que han pedido o reservado (COM-06). */
    rating: RatingSummarySchema.nullable(),
    /** Guardado en mis favoritos (COM-07). */
    favorite: z.boolean(),
    /** Admite reservas de mesa (COM-18). */
    reservable: z.boolean(),
    /** Descuento en la carta al reservar por LUMEN; 0 si no ofrece (COM-19). */
    bookingDiscountPercent: z.number().int().min(0).max(BOOKING_DISCOUNT_MAX),
    /** Lo recomiendo a quienes me siguen (COM-08). */
    recommended: z.boolean(),
    /** Su dirección, si en la misma lista hay otro que se llama igual. */
    where: z.string().optional(),
  })
  .strict();
export type RestaurantCard = z.infer<typeof RestaurantCardSchema>;

/** Órdenes de la lista de locales (COM-04). `recomendado` es el del servidor. */
export const RESTAURANT_SORTS = ['recomendado', 'valoracion', 'precio', 'rapidez'] as const;
export type RestaurantSort = (typeof RESTAURANT_SORTS)[number];

/** Locales que caben en un listado; para ver otros hay que buscar o filtrar. */
export const RESTAURANTS_SHOWN = 100;

export const FOOD_SEARCH_MAX = 40;
export const RestaurantQuerySchema = z
  .object({
    q: z.string().trim().max(FOOD_SEARCH_MAX).optional(),
    cuisine: CuisineSchema.optional(),
    diet: DietSchema.optional(),
    mode: OrderModeSchema.optional(),
    sort: z.enum(RESTAURANT_SORTS).optional(),
  })
  .strict();
export type RestaurantQuery = z.infer<typeof RestaurantQuerySchema>;

export const RestaurantListSchema = z
  .object({ restaurants: z.array(RestaurantCardSchema) })
  .strict();
export type RestaurantList = z.infer<typeof RestaurantListSchema>;

/** Un plato de la carta. Los alérgenos van siempre, aunque la lista esté vacía (COM-23). */
export const DishSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    description: z.string(),
    priceCents: z.number().int(),
    allergens: z.array(AllergenSchema),
    /** Alérgenos que puede llevar por trazas. */
    traces: z.array(AllergenSchema),
    diets: z.array(DietSchema),
  })
  .strict();
export type Dish = z.infer<typeof DishSchema>;

/** Ficha de un restaurante con su carta por secciones (m-com-restaurante). */
export const RestaurantSchema = RestaurantCardSchema.extend({
  description: z.string(),
  address: z.string(),
  sections: z.array(z.object({ name: z.string(), dishes: z.array(DishSchema) }).strict()),
  /** Lo gestiona quien pregunta: en su propio restaurante no puede pedir. */
  mine: z.literal(true).optional(),
}).strict();
export type Restaurant = z.infer<typeof RestaurantSchema>;

export const ORDER_ITEMS_MAX = 30;
export const ORDER_QUANTITY_MAX = 20;
export const ORDER_NOTE_MAX = 140;
export const ADDRESS_MAX = 200;

export const OrderItemInputSchema = z
  .object({
    dishId: IdSchema,
    quantity: z.number().int().min(1).max(ORDER_QUANTITY_MAX),
    /** Nota para la cocina. */
    note: optionalNote(ORDER_NOTE_MAX),
    /** El plato que la persona ha visto: si ya no es el mismo, no se hace el pedido. */
    seen: z
      .object({
        allergens: z.array(AllergenSchema).max(ALLERGENS.length),
        traces: z.array(AllergenSchema).max(ALLERGENS.length),
        name: z.string().optional(),
        diets: z.array(DietSchema).max(ALLERGENS.length).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** Hacer un pedido (m-com-carrito, m-com-pago; COM-10, COM-11, COM-24, COM-33). */
export const OrderCreateSchema = z
  .object({
    restaurantId: IdSchema,
    mode: OrderModeSchema,
    items: z.array(OrderItemInputSchema).min(1).max(ORDER_ITEMS_MAX),
    /** Dirección de entrega; obligatoria a domicilio. */
    address: optionalNote(ADDRESS_MAX),
    /** Instrucciones para quien reparte. */
    instructions: optionalNote(ORDER_NOTE_MAX),
    contactless: z.boolean(),
    /** Lo que la persona ha visto que iba a pagar: si la carta ha cambiado, el pedido no se hace. */
    expectedTotalCents: CentsSchema,
    idempotencyKey: IdempotencyKeySchema,
    /** Pedido de grupo al que se suma esta parte (COM-14): manda su forma de entrega y su dirección. */
    groupId: IdSchema.optional(),
  })
  .strict()
  .refine((order) => order.mode === 'recoger' || order.address.length >= 5, {
    path: ['address'],
  });
export type OrderCreate = z.infer<typeof OrderCreateSchema>;

/** Cancelar: si ya se devolvería menos de lo que la persona ha visto, no se cancela. */
export const OrderCancelSchema = z
  .object({ expectedRefundCents: z.number().int().min(0).optional() })
  .strict();
export type OrderCancel = z.infer<typeof OrderCancelSchema>;

/** Lo que tarda el restaurante en aceptar: hasta entonces cancelar es gratis (COM-38). */
export const ORDER_ACCEPT_MINUTES = 2;
/** Reparto estimado desde que el pedido sale de la cocina. */
export const ORDER_DELIVERY_MINUTES = 15;
/** Lo que un pedido para recoger espera en el local antes de darse por recogido. */
export const PICKUP_WINDOW_MINUTES = 30;

/** `listo` solo existe para recoger y `en-camino`, a domicilio. */
export const ORDER_STATUSES = [
  'recibido',
  'en-cocina',
  'en-camino',
  'listo',
  'entregado',
  'cancelado',
] as const;
export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const OrderItemSchema = z
  .object({
    name: z.string(),
    quantity: z.number().int(),
    unitPriceCents: z.number().int(),
    note: z.string(),
    /** Para repetir el pedido; `null` si el plato ya no está en la carta. */
    dishId: IdSchema.nullable(),
    /** Lo que se declaraba al pedir, aunque la carta cambie después; falta en los más antiguos. */
    allergens: z.array(AllergenSchema).optional(),
    traces: z.array(AllergenSchema).optional(),
  })
  .strict();
export type OrderItem = z.infer<typeof OrderItemSchema>;

/**
 * Incidencia de un pedido entregado (COM-26). Si no llegó se devuelve todo; si falta algo o llegó
 * mal, lo que cuestan los platos señalados. El reembolso va a la cartera.
 *
 * Solo se devuelve al momento una parte del pedido, de hasta `AUTO_REFUND_MAX_CENTS` y una vez cada
 * `AUTO_REFUND_DAYS` por persona, y a unas pocas por restaurante en ese tiempo, que es quien lo paga;
 * el resto lo revisa antes el restaurante (SEG-28).
 */
export const ISSUE_REASONS = ['no-llego', 'falta-algo', 'llego-mal'] as const;
export const IssueReasonSchema = z.enum(ISSUE_REASONS);
export type IssueReason = z.infer<typeof IssueReasonSchema>;
export const ISSUE_TEXT_MAX = 300;
/** Horas desde la entrega en las que se puede reclamar. */
export const ISSUE_WINDOW_HOURS = 24;
export const AUTO_REFUND_DAYS = 30;
export const AUTO_REFUND_MAX_CENTS = 2_000;
/** Con cuentas distintas se pediría siempre gratis en el mismo sitio (R4A-06). */
export const AUTO_REFUNDS_PER_VENUE = 5;
/** Pedidos que una persona puede cancelar en un mismo restaurante en un día. */
export const ORDERS_CANCELLED_MAX = 3;

export const OrderIssueInputSchema = z
  .object({
    reason: IssueReasonSchema,
    /** Posición en el pedido de los platos afectados; vacío si no llegó nada. */
    items: z.array(z.number().int().min(0)).max(ORDER_ITEMS_MAX),
    text: optionalNote(ISSUE_TEXT_MAX),
  })
  .strict()
  .refine((issue) => issue.reason === 'no-llego' || issue.items.length > 0, { path: ['items'] });
export type OrderIssueInput = z.infer<typeof OrderIssueInputSchema>;

/**
 * Lo que no se devuelve al momento lo revisa el restaurante y, si no está de acuerdo o no contesta a
 * tiempo, soporte (SEG-28).
 */
export const ISSUE_STATUSES = ['revision', 'soporte', 'devuelta', 'denegada'] as const;
export const IssueStatusSchema = z.enum(ISSUE_STATUSES);
export type IssueStatus = z.infer<typeof IssueStatusSchema>;
/** Horas que tiene el restaurante para contestar antes de que la incidencia pase a soporte. */
export const CLAIM_REVIEW_HOURS = 24;

export const OrderIssueSchema = z
  .object({
    reason: IssueReasonSchema,
    refundCents: z.number().int(),
    createdAt: IsoDateTimeSchema,
    /** Solo si aún se revisa o se denegó; sin él, la incidencia está devuelta. */
    status: IssueStatusSchema.optional(),
    /** Por qué no se ha devuelto. */
    answer: z.string().optional(),
  })
  .strict();

/** Una incidencia que espera respuesta: qué ha pasado, con qué platos y lo que se devolvería. */
export const OrderClaimSchema = z
  .object({
    orderId: IdSchema,
    reason: IssueReasonSchema,
    /** Los platos reclamados; todos los del pedido si no llegó. */
    items: z.array(z.object({ name: z.string(), quantity: z.number().int() }).strict()),
    totalCents: z.number().int(),
    refundCents: z.number().int(),
    text: z.string(),
    createdAt: IsoDateTimeSchema,
    /** Cómo y cuándo se pidió: lo que hace falta para comprobarlo. */
    orderedMode: OrderModeSchema.optional(),
    orderedAt: IsoDateTimeSchema.optional(),
  })
  .strict();
export type OrderClaim = z.infer<typeof OrderClaimSchema>;
/** Lo que contesta el restaurante; con `answer` explica a soporte por qué no está de acuerdo. */
export const ClaimAnswerSchema = z
  .object({ refund: z.boolean(), answer: optionalNote(ISSUE_TEXT_MAX).optional() })
  .strict();
export type ClaimAnswer = z.infer<typeof ClaimAnswerSchema>;
export const claimHistory = z
  .object({ orders: z.number().int(), claims: z.number().int() })
  .strict();
export const CLAIM_HISTORY_DAYS = 90;
/** Busca el historial de cada quien; quien no sale no ha pedido nada últimamente. */
export function historyById<Id>(rows: ({ id: Id } & z.infer<typeof claimHistory>)[]) {
  const found = new Map(rows.map(({ id, ...history }) => [id, history]));
  return (id: Id) => found.get(id) ?? { orders: 0, claims: 0 };
}
/** La cola de soporte: además, de quién y de qué restaurante es, y qué contestó este. */
export const StaffOrderClaimSchema = OrderClaimSchema.extend({
  restaurantName: z.string(),
  username: z.string().nullable(),
  orderedMode: OrderModeSchema,
  orderedAt: IsoDateTimeSchema,
  /** Lo que explicó el restaurante; vacío si no dijo nada. */
  venueAnswer: z.string(),
  /** Pedidos e incidencias de los últimos `CLAIM_HISTORY_DAYS`, de la persona y del restaurante. */
  customerHistory: claimHistory,
  venueHistory: claimHistory,
  /** Cuándo lo rechazó el restaurante; nulo si no contestó a tiempo. */
  rejectedAt: IsoDateTimeSchema.nullable(),
  /** Lo que leyó quien reclamó si se le denegó; vacío mientras no se decide. */
  answer: z.string(),
}).strict();
export const CLAIM_ANSWER_MAX = 500;
const claimReason = visibleText(CLAIM_ANSWER_MAX, 10);
/**
 * Lo que decide soporte: devolver lo reclamado, solo una parte o nada. Si no es todo, quien reclamó
 * lee por qué (COM-26).
 */
export const StaffClaimAnswerSchema = z.union([
  z.object({ refund: z.literal(true) }).strict(),
  z
    .object({ refund: z.literal(true), amountCents: z.number().int().min(1), answer: claimReason })
    .strict(),
  z.object({ refund: z.literal(false), answer: claimReason }).strict(),
]);
export type StaffClaimAnswer = z.infer<typeof StaffClaimAnswerSchema>;
export type StaffOrderClaim = z.infer<typeof StaffOrderClaimSchema>;

/** Lo que se devuelve si se cancela ahora (COM-38). */
export const OrderCancellationSchema = z
  .object({ allowed: z.boolean(), refundCents: z.number().int() })
  .strict();
export type OrderCancellation = z.infer<typeof OrderCancellationSchema>;

export const OrderSchema = z
  .object({
    id: IdSchema,
    restaurantId: IdSchema,
    restaurantName: z.string(),
    /** Para la foto del pedido. */
    cuisine: CuisineSchema.optional(),
    /** Dónde se recoge, aunque el local ya no se pueda abrir en la app. */
    venueAddress: z.string().optional(),
    /** El local sigue en LUMEN: su ficha y sus reseñas se pueden abrir. */
    venueListed: z.literal(true).optional(),
    /** Ya tiene su reseña de este restaurante: escribirla otra vez la cambia. */
    reviewed: z.literal(true).optional(),
    mode: OrderModeSchema,
    status: OrderStatusSchema,
    items: z.array(OrderItemSchema),
    address: z.string(),
    instructions: z.string(),
    contactless: z.boolean(),
    subtotalCents: z.number().int(),
    deliveryFeeCents: z.number().int(),
    totalCents: z.number().int(),
    refundedCents: z.number().int(),
    /** Cuándo empezó o empezará cada paso. */
    acceptedAt: IsoDateTimeSchema,
    readyAt: IsoDateTimeSchema,
    /** Entrega o recogida estimada. */
    etaAt: IsoDateTimeSchema,
    cancellation: OrderCancellationSchema,
    /** La incidencia abierta sobre el pedido, si la hay. */
    issue: OrderIssueSchema.nullable(),
    /** Aún se puede reclamar: entregado, dentro del plazo y sin incidencia. */
    canReport: z.boolean(),
    /** Lo canceló el restaurante porque no podía prepararlo; se devuelve entero (COM-28). */
    rejected: z.boolean(),
    /**
     * Por dónde va el reparto, de 0 (sale del restaurante) a 1 (llega): solo mientras el pedido
     * está en camino; antes y después no se sigue a nadie (COM-34).
     */
    courier: z
      .object({ progress: z.number().min(0).max(1) })
      .strict()
      .nullable(),
    /** Pedido de grupo del que forma parte (COM-14). */
    groupId: IdSchema.nullable(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type Order = z.infer<typeof OrderSchema>;

export const ORDERS_SHOWN = 50;
/**
 * `limit` es para las portadas, que solo miran el que está en marcha o el último; `before`, el último
 * que ya se ha visto, para seguir hacia atrás.
 */
export const OrderListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(ORDERS_SHOWN).optional(),
    before: IdSchema.optional(),
  })
  .strict();
export type OrderListQuery = z.infer<typeof OrderListQuerySchema>;

export const OrderListSchema = z.object({ orders: z.array(OrderSchema) }).strict();
export type OrderList = z.infer<typeof OrderListSchema>;

/** Direcciones guardadas con sus instrucciones de entrega (COM-33, m-com-direcciones). */
export const ADDRESSES_MAX = 10;
export const ADDRESS_LABEL_MAX = 30;
export const AddressInputSchema = z
  .object({
    label: visibleText(ADDRESS_LABEL_MAX),
    line: visibleText(ADDRESS_MAX, 5),
    instructions: optionalNote(ORDER_NOTE_MAX),
    contactless: z.boolean(),
  })
  .strict();
export type AddressInput = z.infer<typeof AddressInputSchema>;

/** La respuesta no repite la limpieza de la entrada: una dirección ya guardada siempre se puede leer. */
export const AddressSchema = z
  .object({
    id: IdSchema,
    label: z.string(),
    line: z.string(),
    instructions: z.string(),
    contactless: z.boolean(),
  })
  .strict();
export type Address = z.infer<typeof AddressSchema>;

export const AddressListSchema = z.object({ addresses: z.array(AddressSchema) }).strict();
export type AddressList = z.infer<typeof AddressListSchema>;

/** Reseñas verificadas (COM-06): solo de quien ha recibido un pedido o ha ido con reserva. */
export const REVIEW_TEXT_MAX = 500;
export const ReviewInputSchema = z
  .object({ stars: StarsSchema, text: optionalText(REVIEW_TEXT_MAX) })
  .strict();
export type ReviewInput = z.infer<typeof ReviewInputSchema>;

/** Las reseñas no llevan nombre: Comida no conoce el perfil de Social de quien escribe. */
export const ReviewSchema = z
  .object({
    id: IdSchema,
    stars: StarsSchema,
    text: z.string(),
    mine: z.boolean(),
    /** Lo que ha contestado el restaurante, a la vista de todos (EMP-05). */
    reply: z.string().nullable(),
    updatedAt: IsoDateTimeSchema,
    /** Qué le permite escribirla: un pedido entregado o solo una reserva, que no prueba que fuera. */
    from: z.enum(['pedido', 'reserva']).optional(),
  })
  .strict();
export type Review = z.infer<typeof ReviewSchema>;

export const ReviewListSchema = z
  .object({
    rating: RatingSummarySchema.nullable(),
    reviews: z.array(ReviewSchema),
    /** Puedo escribir o cambiar mi reseña: he pedido o reservado aquí. */
    canReview: z.boolean(),
    /** Desde dónde sigue la lista; no viene si ya están todas. */
    next: IdSchema.optional(),
  })
  .strict();
/** Las reseñas por páginas; con `pending`, solo las que el restaurante no ha contestado. */
export const ReviewListQuerySchema = z
  .object({ before: IdSchema.optional(), pending: z.literal('1').optional() })
  .strict();
export type ReviewListQuery = z.infer<typeof ReviewListQuerySchema>;
export type ReviewList = z.infer<typeof ReviewListSchema>;

/** Reserva de mesa (COM-18, COM-31, COM-32). Día y hora son los del reloj del restaurante. */
export const PARTY_MAX = 12;
/** Desde cuántos comensales hace falta la identidad verificada para reservar: es media sala vacía. */
export const PARTY_VERIFIED_FROM = 7;
/** Lo que tiene el restaurante para decir que alguien no vino, o para corregirlo. */
export const NO_SHOW_HOURS = 24;
export const RESERVATION_DAYS_AHEAD = 60;
export const RESERVATIONS_ACTIVE_MAX = 5;
/** Mesas que puede tener una persona el mismo día en el mismo restaurante. */
export const RESERVATIONS_PER_DAY = 2;
/** Mesas de un mismo día y local que puede soltar una persona antes de no poder pedir otra. */
export const RESERVATIONS_DROPPED_MAX = 3;
export const RESERVATION_NOTES_MAX = 200;
/** Cada cuánto hay una hora de reserva y cuánto se guarda la mesa. */
export const RESERVATION_SLOT_MINUTES = 30;
export const RESERVATION_TABLE_MINUTES = 90;
export const OCCASIONS = ['ninguna', 'cumpleanos', 'aniversario', 'cita', 'trabajo'] as const;
export const OccasionSchema = z.enum(OCCASIONS);
export type Occasion = z.infer<typeof OccasionSchema>;
export const SlotTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const PartySchema = z.number().int().min(1).max(PARTY_MAX);

export const AvailabilityQuerySchema = z
  .object({
    date: IsoDateSchema,
    party: z.coerce.number().pipe(PartySchema),
    /** Una reserva propia que se está cambiando: sus plazas cuentan como libres. */
    reservation: IdSchema.optional(),
  })
  .strict();
export type AvailabilityQuery = z.infer<typeof AvailabilityQuerySchema>;

export const AvailabilitySchema = z
  .object({
    slots: z.array(z.object({ time: SlotTimeSchema, free: z.boolean() }).strict()),
    /** Descuento en la carta que se lleva quien reserve ahora (COM-19); 0 si no hay. */
    discountPercent: z.number().int().min(0).max(BOOKING_DISCOUNT_MAX),
    /** Las plazas del local: un grupo mayor no cabe a ninguna hora ni aunque se libere una mesa. */
    seats: z.number().int().optional(),
    restaurantName: z.string().optional(),
  })
  .strict();
export type Availability = z.infer<typeof AvailabilitySchema>;

const reservationFields = {
  date: IsoDateSchema,
  time: SlotTimeSchema,
  partySize: PartySchema,
  occasion: OccasionSchema,
  /** Alergias y preferencias para el restaurante (COM-32). */
  notes: optionalNote(RESERVATION_NOTES_MAX),
};
export const ReservationUpdateSchema = z.object(reservationFields).strict();
export type ReservationUpdate = z.infer<typeof ReservationUpdateSchema>;
export const ReservationCreateSchema = z
  .object({ restaurantId: IdSchema, ...reservationFields })
  .strict();
export type ReservationCreate = z.infer<typeof ReservationCreateSchema>;

export const RESERVATION_STATUSES = ['confirmada', 'pasada', 'cancelada'] as const;
export const ReservationSchema = z
  .object({
    id: IdSchema,
    restaurantId: IdSchema,
    restaurantName: z.string(),
    address: z.string(),
    status: z.enum(RESERVATION_STATUSES),
    /** Descuento en la carta que tenía el restaurante al reservar; se aplica al llegar (COM-19). */
    discountPercent: z.number().int().min(0).max(BOOKING_DISCOUNT_MAX),
    /** La ha cancelado el restaurante; no viene en las demás. */
    byVenue: z.literal(true).optional(),
    /** El restaurante dice que no se presentó: no puede reseñar por esa mesa. */
    noShow: z.literal(true).optional(),
    ...reservationFields,
    notes: z.string(),
  })
  .strict();
export type Reservation = z.infer<typeof ReservationSchema>;

export const ReservationListSchema = z
  .object({ reservations: z.array(ReservationSchema) })
  .strict();
export type ReservationList = z.infer<typeof ReservationListSchema>;

/* ---------- Listas de restaurantes para compartir (COM-07) ---------- */

export const FOOD_LISTS_MAX = 10;
export const FOOD_LIST_ITEMS_MAX = 50;
export const FOOD_LIST_NAME_MAX = 40;

export const FoodListInputSchema = z.object({ name: visibleText(FOOD_LIST_NAME_MAX, 2) }).strict();
export type FoodListInput = z.infer<typeof FoodListInputSchema>;

export const FoodListSharingSchema = z.object({ shared: z.boolean() }).strict();
export type FoodListSharing = z.infer<typeof FoodListSharingSchema>;

/** Una lista propia: con qué locales, para marcar en cuáles está ya un restaurante. */
export const FoodListSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    /** Con el enlace, cualquier persona con cuenta puede verla; nunca dice de quién es. */
    shared: z.boolean(),
    restaurantIds: z.array(IdSchema),
  })
  .strict();
export type FoodList = z.infer<typeof FoodListSchema>;

export const FoodListsSchema = z.object({ lists: z.array(FoodListSchema) }).strict();
export type FoodLists = z.infer<typeof FoodListsSchema>;

export const FoodListDetailSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    shared: z.boolean(),
    mine: z.boolean(),
    restaurants: z.array(RestaurantCardSchema),
  })
  .strict();
export type FoodListDetail = z.infer<typeof FoodListDetailSchema>;

/* ---------- Lista de espera de una hora llena (COM-31) ---------- */

export const WAITLIST_MAX = 5;

export const WaitlistJoinSchema = z
  .object({
    restaurantId: IdSchema,
    date: IsoDateSchema,
    time: SlotTimeSchema,
    partySize: PartySchema,
  })
  .strict();
export type WaitlistJoin = z.infer<typeof WaitlistJoinSchema>;

export const WaitlistEntrySchema = z
  .object({
    id: IdSchema,
    restaurantId: IdSchema,
    restaurantName: z.string(),
    date: IsoDateSchema,
    time: SlotTimeSchema,
    partySize: PartySchema,
    /** Si ahora mismo cabe el grupo a esa hora: toca reservar antes de que se la lleve otra persona. */
    free: z.boolean(),
  })
  .strict();
export type WaitlistEntry = z.infer<typeof WaitlistEntrySchema>;

export const WaitlistSchema = z.object({ entries: z.array(WaitlistEntrySchema) }).strict();
export type Waitlist = z.infer<typeof WaitlistSchema>;

/* ---------- Restaurantes con dueño y su panel (COM-28, EMP-03, EMP-05) ---------- */

export const OWNED_RESTAURANTS_MAX = 3;
export const SEATS_MAX = 200;
export const DISH_PRICE_MAX_CENTS = 50_000;
export const MENU_DISHES_MAX = 80;
export const MENU_SECTION_MAX = 30;
export const DISH_NAME_MAX = 60;

/** El nombre de LUMEN no se usa en un local: parecería de la casa. */
const LOOKALIKES: Record<string, string> = {
  ι: 'l',
  і: 'l',
  υ: 'u',
  μ: 'm',
  м: 'm',
  ε: 'e',
  е: 'e',
  ν: 'n',
  η: 'n',
  п: 'n',
};
const isBrand = (name: string) =>
  /(^|\P{L})l\P{L}*u\P{L}*m\P{L}*e\P{L}*n/u.test(
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[ιіυμмεеνηп]/g, (letter) => LOOKALIKES[letter]!),
  );
export const VENUE_NAME_MAX = 60;
export const VENUE_ABOUT_MAX = 200;
export const PREP_MINUTES_MIN = 5;
export const PREP_MINUTES_MAX = 90;
const venueName = visibleText(VENUE_NAME_MAX, 2).refine((name) => !isBrand(name));

/** Lo que el dueño dice de su restaurante. Tiene que ofrecer entrega, recogida o las dos. */
export const OwnedRestaurantInputSchema = z
  .object({
    name: venueName,
    cuisine: CuisineSchema,
    priceLevel: PriceLevelSchema,
    description: optionalText(VENUE_ABOUT_MAX),
    address: visibleText(ADDRESS_MAX, 5),
    prepMinutes: z.number().int().min(PREP_MINUTES_MIN).max(PREP_MINUTES_MAX),
    delivery: z.boolean(),
    pickup: z.boolean(),
    deliveryFeeCents: z.number().int().min(0).max(1_000),
    opensAt: SlotTimeSchema,
    closesAt: SlotTimeSchema,
    /** Plazas que se pueden reservar a la vez; 0 si no admite reservas. */
    seats: z.number().int().min(0).max(SEATS_MAX),
    /** Quién vende (NUC-06). Hace falta para abrir; sin él, al corregir se queda el que había. */
    business: FoodBusinessInputSchema.optional(),
  })
  .strict()
  .refine((input) => input.delivery || input.pickup);
export type OwnedRestaurantInput = z.infer<typeof OwnedRestaurantInputSchema>;

/** Los datos del local tal como están guardados, para corregirlos con el mismo formulario del alta. */
export const VenueSchema = z
  .object({
    ...OwnedRestaurantInputSchema.shape,
    name: z.string(),
    address: z.string(),
    description: z.string(),
    business: BusinessSchema.optional(),
  })
  .strict();
export type Venue = z.infer<typeof VenueSchema>;

/** Valores de una lista cerrada, sin repetir. */
const distinct = <T extends string>(item: z.ZodType<T, T>) =>
  z
    .array(item)
    .max(ALLERGENS.length)
    .transform((values) => [...new Set(values)]);

/** Un plato nuevo. Los alérgenos se declaran siempre, aunque la lista quede vacía (COM-23). */
export const DishInputSchema = z
  .object({
    section: visibleText(MENU_SECTION_MAX),
    name: visibleText(DISH_NAME_MAX),
    description: optionalText(ORDER_NOTE_MAX),
    priceCents: z.number().int().min(1).max(DISH_PRICE_MAX_CENTS),
    allergens: distinct(AllergenSchema),
    traces: distinct(AllergenSchema),
    diets: distinct(DietSchema),
  })
  .strict()
  .refine((dish) => !dietClashes(dish).length, { path: ['diets'] });
export type DishInput = z.infer<typeof DishInputSchema>;

/** Un plato de la carta visto por el dueño, esté o no a la venta. */
export const OwnedDishSchema = DishSchema.extend({
  section: z.string(),
  available: z.boolean(),
}).strict();
export type OwnedDish = z.infer<typeof OwnedDishSchema>;

export const DishAvailabilitySchema = z.object({ available: z.boolean() }).strict();
export type DishAvailability = z.infer<typeof DishAvailabilitySchema>;

/** Un pedido visto desde la cocina: qué preparar y para cuándo, sin datos de quien lo pidió. */
export const KitchenOrderSchema = z
  .object({
    id: IdSchema,
    status: OrderStatusSchema,
    mode: OrderModeSchema,
    items: z.array(
      z.object({ name: z.string(), quantity: z.number().int(), note: z.string() }).strict(),
    ),
    subtotalCents: z.number().int(),
    /** Aún no ha salido de cocina: el restaurante puede rechazarlo. */
    canReject: z.boolean(),
    /**
     * Pedido de grupo: sus partes llevan el mismo valor y van a la misma entrega (COM-14). Es una
     * marca para juntarlas, no el identificador del grupo, que abre su dirección y sus nombres.
     */
    groupId: IdSchema.nullable(),
    createdAt: IsoDateTimeSchema,
    /** Para cuándo tiene que estar hecho. */
    readyAt: IsoDateTimeSchema.optional(),
    /** De sus platos, lo que se ha devuelto al cliente; no viene si no se ha devuelto nada. */
    returnedCents: z.number().int().positive().optional(),
    /** El equipo de LUMEN revisa su incidencia; no viene en los demás. */
    underReview: z.literal(true).optional(),
    /** Lo que se reclamó, si ya está decidido. */
    complaint: z.object({ reason: IssueReasonSchema, text: z.string() }).strict().optional(),
    /** Lo que decidió LUMEN cuando el restaurante no estaba de acuerdo; no viene en los demás. */
    verdict: z.enum(['devuelta', 'denegada']).optional(),
  })
  .strict();
export type KitchenOrder = z.infer<typeof KitchenOrderSchema>;

/** Una reserva vista desde la sala: cuándo, cuántas personas y la nota, sin nombre. */
export const TableBookingSchema = z
  .object({
    id: IdSchema,
    date: z.iso.date(),
    time: z.string(),
    partySize: z.number().int(),
    occasion: OccasionSchema,
    notes: z.string(),
    /** El descuento que se le prometió al reservar (COM-19); no viene si no lleva. */
    discountPercent: z.number().int().positive().optional(),
    /** Ya ha llegado su hora: no se puede cancelar. No viene en las demás. */
    started: z.literal(true).optional(),
    /** El restaurante ha marcado que no vino nadie; no viene en las demás. */
    noShow: z.literal(true).optional(),
  })
  .strict();
export type TableBooking = z.infer<typeof TableBookingSchema>;

/** Si quien reservó se presentó. */
export const AttendanceSchema = z.object({ came: z.boolean() }).strict();
export type Attendance = z.infer<typeof AttendanceSchema>;

/** Lo reservado un día: cuántas mesas y cuántas personas. */
export const BookingDaySchema = z
  .object({ date: z.iso.date(), tables: z.number().int(), people: z.number().int() })
  .strict();
export type BookingDay = z.infer<typeof BookingDaySchema>;

/** Las mesas de un día del restaurante propio. */
export const DayBookingsQuerySchema = z.object({ date: IsoDateSchema }).strict();
export type DayBookingsQuery = z.infer<typeof DayBookingsQuerySchema>;
export const DayBookingsSchema = z.object({ reservations: z.array(TableBookingSchema) }).strict();
export type DayBookings = z.infer<typeof DayBookingsSchema>;

/** Incidencias que se enseñan a la vez, al restaurante y a soporte: contestando salen las demás. */
export const CLAIMS_SHOWN = 50;

/** Los pedidos del restaurante propio por páginas, el último primero. */
export const VenueOrdersQuerySchema = OrderListQuerySchema.pick({ before: true });
export type VenueOrdersQuery = z.infer<typeof VenueOrdersQuerySchema>;
export const VenueOrdersSchema = z
  .object({ orders: z.array(KitchenOrderSchema), next: IdSchema.optional() })
  .strict();
export type VenueOrders = z.infer<typeof VenueOrdersSchema>;

export const OwnedRestaurantSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    open: z.boolean(),
    rating: RatingSummarySchema.nullable(),
    bookingDiscountPercent: z.number().int().min(0).max(BOOKING_DISCOUNT_MAX),
    /** Horario de hoy en la hora local, `HH:MM`; iguales si no cierra. */
    opensAt: SlotTimeSchema,
    closesAt: SlotTimeSchema,
    /** No acepta pedidos hasta que se quite la pausa; no viene si no está en pausa. */
    paused: z.literal(true).optional(),
    /** En la lista de los locales propios: pedidos por preparar e incidencias sin contestar. */
    toPrepare: z.number().int().positive().optional(),
    toAnswer: z.number().int().positive().optional(),
  })
  .strict();
export type OwnedRestaurant = z.infer<typeof OwnedRestaurantSchema>;
export const OwnedRestaurantListSchema = z
  .object({ restaurants: z.array(OwnedRestaurantSchema) })
  .strict();
export type OwnedRestaurantList = z.infer<typeof OwnedRestaurantListSchema>;

/** Lo que falta para completar la ficha se mira en el panel (AUD-05). */
export const VenueDetailsSchema = z
  .object({ description: z.string(), seats: z.number().int() })
  .strict();

/** Dejar de aceptar pedidos un rato, sin tocar el horario ni las reservas (COM-28). */
export const VenuePauseSchema = z.object({ paused: z.boolean() }).strict();
export type VenuePause = z.infer<typeof VenuePauseSchema>;

/** Lo que le falta a la ficha de un local para verse completa ante los clientes (AUD-05). */
export const PANEL_GAPS = ['descripcion', 'carta', 'aforo'] as const;
export type PanelGap = (typeof PANEL_GAPS)[number];

/** Panel del restaurante (COM-28, EMP-03): lo de hoy, la carta y lo que viene. */
export const RestaurantPanelSchema = z
  .object({
    restaurant: OwnedRestaurantSchema,
    details: VenueDetailsSchema,
    /** Lo que aún falta por rellenar; vacío si la ficha está completa. */
    missing: z.array(z.enum(PANEL_GAPS)),
    /** Pedidos de hoy que no se han cancelado y lo vendido con ellos, sin el envío ni lo devuelto. */
    ordersToday: z.number().int(),
    salesTodayCents: z.number().int(),
    orders: z.array(KitchenOrderSchema),
    /** Incidencias que esperan la respuesta del restaurante; no viene si no hay. */
    claims: z.array(OrderClaimSchema).optional(),
    /** Las mesas de los primeros días, enteros; las de los demás se piden por día. */
    reservations: z.array(TableBookingSchema),
    /** Todos los días con mesas, también los que no caben en `reservations`. */
    bookingDays: z.array(BookingDaySchema).optional(),
    /** Las que han empezado en las últimas `NO_SHOW_HOURS`, para decir quién no vino. */
    pastTables: z.array(TableBookingSchema).optional(),
    dishes: z.array(OwnedDishSchema),
  })
  .strict();
export type RestaurantPanel = z.infer<typeof RestaurantPanelSchema>;

/**
 * Respuesta pública del restaurante a una reseña (EMP-05); vacía la quita. `seen` es el `updatedAt`
 * de la reseña que se leyó: si ha cambiado, no se contesta a otra cosa.
 */
export const ReviewReplySchema = z
  .object({ text: optionalText(REVIEW_TEXT_MAX), seen: IsoDateTimeSchema.optional() })
  .strict();
export type ReviewReply = z.infer<typeof ReviewReplySchema>;

/* ---------- Liquidaciones del restaurante (COM-29, EMP-04) ---------- */

/** Comisión de LUMEN sobre lo vendido, en tanto por ciento entero. */
export const SETTLEMENT_COMMISSION_PERCENT = 10;

/** Una liquidación: lo vendido en unos pedidos, la comisión de LUMEN y lo que cobra el restaurante. */
export const SettlementSchema = z
  .object({
    id: IdSchema,
    orders: z.number().int(),
    grossCents: z.number().int(),
    commissionCents: z.number().int(),
    netCents: z.number().int(),
    /** Los envíos de esos pedidos, que son para LUMEN y no entran en las ventas. */
    shippingCents: z.number().int().optional(),
    /** `false` mientras el ingreso en la cuenta de Banco no se ha podido hacer; se reintenta. */
    paid: z.boolean(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type Settlement = z.infer<typeof SettlementSchema>;

const settlementSum = z.object({ orders: z.number().int(), netCents: z.number().int() }).strict();
export const SettlementListSchema = z
  .object({
    /** Para la factura: desde Banco se llega también a los cobros de un local ya cerrado. */
    restaurantName: z.string().optional(),
    /** Lo que se cobraría ahora: pedidos entregados con el plazo de reclamación ya cerrado. */
    pending: settlementSum,
    /** Lo vendido que aún se puede reclamar, y lo que espera a que se resuelva una incidencia. */
    waiting: settlementSum.optional(),
    disputed: settlementSum.optional(),
    /** Hay más pedidos por cobrar de los que caben en una liquidación: salen al cobrar esta. */
    more: z.literal(true).optional(),
    settlements: z.array(SettlementSchema),
    /** La última que se ve, si hay anteriores: se piden con `before`. */
    next: IdSchema.optional(),
  })
  .strict();
export type SettlementList = z.infer<typeof SettlementListSchema>;

/** Descuento en la carta por reservar que fija quien gestiona el restaurante (COM-19). */
export const BOOKING_DISCOUNTS = [0, 10, 15, 20, 30] as const;
export const BookingDiscountSchema = z
  .object({ percent: z.number().int().min(0).max(BOOKING_DISCOUNT_MAX) })
  .strict();
export type BookingDiscount = z.infer<typeof BookingDiscountSchema>;

/** Restaurantes por módulo de la portada. */
export const HOME_MODULE_MAX = 6;
/** Personas que se enseñan junto a un restaurante recomendado. */
export const HOME_FRIENDS_SHOWN = 3;

/**
 * Portada personal de Comida (COM-01, COM-08, COM-19): lo que se adapta a lo que cada persona pide
 * y a quién sigue. Un módulo sin nada llega vacío y la app no lo pinta.
 */
export const ComidaHomeSchema = z
  .object({
    /** Donde más ha pedido. */
    again: z.array(RestaurantCardSchema),
    /** De la cocina que más pide, sitios donde aún no ha pedido. */
    forYou: z.array(RestaurantCardSchema),
    /** Si `forYou` sale de sus pedidos; si no, son los de más descuento, iguales para todo el mundo. */
    personal: z.boolean().optional(),
    /** Con descuento por reservar. */
    deals: z.array(RestaurantCardSchema),
    /** Lo que recomiendan las personas a las que sigue. */
    friends: z.array(
      z
        .object({
          restaurant: RestaurantCardSchema,
          people: z.array(PublicProfileSchema),
          others: z.number().int().min(0),
        })
        .strict(),
    ),
  })
  .strict();
export type ComidaHome = z.infer<typeof ComidaHomeSchema>;

/** Horas que un pedido de grupo admite partes nuevas si quien lo abrió no lo cierra antes. */
export const GROUP_ORDER_HOURS = 2;
export const GROUP_PARTS_MAX = 12;
/** Partes sin cancelar que puede tener una misma persona. */
export const GROUP_PARTS_EACH = 3;

/**
 * Pedido de grupo (COM-14): una persona lo abre en un restaurante con su forma de entrega y las
 * demás se suman con el enlace. Cada una pide y paga lo suyo; el envío se paga una vez, con la
 * primera parte.
 */
export const GroupOrderCreateSchema = z
  .object({
    restaurantId: IdSchema,
    mode: OrderModeSchema,
    address: z.string().trim().max(ADDRESS_MAX),
  })
  .strict()
  .refine((group) => group.mode === 'recoger' || group.address.length >= 5, { path: ['address'] });
export type GroupOrderCreate = z.infer<typeof GroupOrderCreateSchema>;

export const GroupOrderSchema = z
  .object({
    id: IdSchema,
    restaurantId: IdSchema,
    restaurantName: z.string(),
    mode: OrderModeSchema,
    address: z.string(),
    /** Aún admite partes. */
    open: z.boolean(),
    /** Lo abrí yo: puedo cerrarlo. */
    host: z.boolean(),
    /** Nadie ha pagado aún el envío: lo paga la siguiente parte. */
    feePending: z.boolean(),
    /** El restaurante no cobra el envío; no viene si lo cobra o si se recoge. */
    freeDelivery: z.literal(true).optional(),
    parts: z.array(
      z
        .object({
          person: PublicProfileSchema.nullable(),
          mine: z.boolean(),
          itemCount: z.number().int(),
          totalCents: z.number().int(),
        })
        .strict(),
    ),
  })
  .strict();
export type GroupOrder = z.infer<typeof GroupOrderSchema>;
