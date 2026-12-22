import { z } from 'zod';
import { CentsSchema, IdempotencyKeySchema } from './banco';
import {
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  RatingSummarySchema,
  StarsSchema,
} from './common';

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

export const ORDER_MODES = ['domicilio', 'recoger'] as const;
export const OrderModeSchema = z.enum(ORDER_MODES);
export type OrderMode = z.infer<typeof OrderModeSchema>;

export const PRICE_LEVELS = [1, 2, 3] as const;
export const PriceLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type PriceLevel = z.infer<typeof PriceLevelSchema>;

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
    /** Media de las reseñas de clientes que han pedido o reservado (COM-06). */
    rating: RatingSummarySchema.nullable(),
    /** Guardado en mis favoritos (COM-07). */
    favorite: z.boolean(),
    /** Admite reservas de mesa (COM-18). */
    reservable: z.boolean(),
  })
  .strict();
export type RestaurantCard = z.infer<typeof RestaurantCardSchema>;

export const RestaurantQuerySchema = z
  .object({
    q: z.string().trim().max(40).optional(),
    cuisine: CuisineSchema.optional(),
    diet: DietSchema.optional(),
    mode: OrderModeSchema.optional(),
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
    note: z.string().trim().max(ORDER_NOTE_MAX),
  })
  .strict();
export type OrderItemInput = z.infer<typeof OrderItemInputSchema>;

/** Hacer un pedido (m-com-carrito, m-com-pago; COM-10, COM-11, COM-24, COM-33). */
export const OrderCreateSchema = z
  .object({
    restaurantId: IdSchema,
    mode: OrderModeSchema,
    items: z.array(OrderItemInputSchema).min(1).max(ORDER_ITEMS_MAX),
    /** Dirección de entrega; obligatoria a domicilio. */
    address: z.string().trim().max(ADDRESS_MAX),
    /** Instrucciones para quien reparte. */
    instructions: z.string().trim().max(ORDER_NOTE_MAX),
    contactless: z.boolean(),
    /** Lo que la persona ha visto que iba a pagar: si la carta ha cambiado, el pedido no se hace. */
    expectedTotalCents: CentsSchema,
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict()
  .refine((order) => order.mode === 'recoger' || order.address.length >= 5, {
    path: ['address'],
  });
export type OrderCreate = z.infer<typeof OrderCreateSchema>;

/** Lo que tarda el restaurante en aceptar: hasta entonces cancelar es gratis (COM-38). */
export const ORDER_ACCEPT_MINUTES = 2;
/** Reparto estimado desde que el pedido sale de la cocina. */
export const ORDER_DELIVERY_MINUTES = 15;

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
  })
  .strict();
export type OrderItem = z.infer<typeof OrderItemSchema>;

/**
 * Incidencia de un pedido entregado (COM-26). Si no llegó se devuelve todo; si falta algo o llegó
 * mal, lo que cuestan los platos señalados. El reembolso va a la cartera.
 */
export const ISSUE_REASONS = ['no-llego', 'falta-algo', 'llego-mal'] as const;
export const IssueReasonSchema = z.enum(ISSUE_REASONS);
export type IssueReason = z.infer<typeof IssueReasonSchema>;
export const ISSUE_TEXT_MAX = 300;
/** Horas desde la entrega en las que se puede reclamar. */
export const ISSUE_WINDOW_HOURS = 24;

export const OrderIssueInputSchema = z
  .object({
    reason: IssueReasonSchema,
    /** Posición en el pedido de los platos afectados; vacío si no llegó nada. */
    items: z.array(z.number().int().min(0)).max(ORDER_ITEMS_MAX),
    text: z.string().trim().max(ISSUE_TEXT_MAX),
  })
  .strict()
  .refine((issue) => issue.reason === 'no-llego' || issue.items.length > 0, { path: ['items'] });
export type OrderIssueInput = z.infer<typeof OrderIssueInputSchema>;

export const OrderIssueSchema = z
  .object({
    reason: IssueReasonSchema,
    refundCents: z.number().int(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type OrderIssue = z.infer<typeof OrderIssueSchema>;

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
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type Order = z.infer<typeof OrderSchema>;

export const OrderListSchema = z.object({ orders: z.array(OrderSchema) }).strict();
export type OrderList = z.infer<typeof OrderListSchema>;

/** Direcciones guardadas con sus instrucciones de entrega (COM-33, m-com-direcciones). */
export const ADDRESSES_MAX = 10;
export const AddressInputSchema = z
  .object({
    label: z.string().trim().min(1).max(30),
    line: z.string().trim().min(5).max(ADDRESS_MAX),
    instructions: z.string().trim().max(ORDER_NOTE_MAX),
    contactless: z.boolean(),
  })
  .strict();
export type AddressInput = z.infer<typeof AddressInputSchema>;

export const AddressSchema = AddressInputSchema.extend({ id: IdSchema }).strict();
export type Address = z.infer<typeof AddressSchema>;

export const AddressListSchema = z.object({ addresses: z.array(AddressSchema) }).strict();
export type AddressList = z.infer<typeof AddressListSchema>;

/** Reseñas verificadas (COM-06): solo de quien ha recibido un pedido o ha ido con reserva. */
export const REVIEW_TEXT_MAX = 500;
export const ReviewInputSchema = z
  .object({ stars: StarsSchema, text: z.string().trim().max(REVIEW_TEXT_MAX) })
  .strict();
export type ReviewInput = z.infer<typeof ReviewInputSchema>;

/** Las reseñas no llevan nombre: Comida no conoce el perfil de Social de quien escribe. */
export const ReviewSchema = z
  .object({
    id: IdSchema,
    stars: StarsSchema,
    text: z.string(),
    mine: z.boolean(),
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type Review = z.infer<typeof ReviewSchema>;

export const ReviewListSchema = z
  .object({
    rating: RatingSummarySchema.nullable(),
    reviews: z.array(ReviewSchema),
    /** Puedo escribir o cambiar mi reseña: he pedido o reservado aquí. */
    canReview: z.boolean(),
  })
  .strict();
export type ReviewList = z.infer<typeof ReviewListSchema>;

/** Reserva de mesa (COM-18, COM-31, COM-32). Día y hora son los del reloj del restaurante. */
export const PARTY_MAX = 12;
export const RESERVATION_DAYS_AHEAD = 60;
export const RESERVATIONS_ACTIVE_MAX = 5;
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
  .object({ date: IsoDateSchema, party: z.coerce.number().pipe(PartySchema) })
  .strict();
export type AvailabilityQuery = z.infer<typeof AvailabilityQuerySchema>;

export const AvailabilitySchema = z
  .object({ slots: z.array(z.object({ time: SlotTimeSchema, free: z.boolean() }).strict()) })
  .strict();
export type Availability = z.infer<typeof AvailabilitySchema>;

const reservationFields = {
  date: IsoDateSchema,
  time: SlotTimeSchema,
  partySize: PartySchema,
  occasion: OccasionSchema,
  /** Alergias y preferencias para el restaurante (COM-32). */
  notes: z.string().trim().max(RESERVATION_NOTES_MAX),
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
    ...reservationFields,
  })
  .strict();
export type Reservation = z.infer<typeof ReservationSchema>;

export const ReservationListSchema = z
  .object({ reservations: z.array(ReservationSchema) })
  .strict();
export type ReservationList = z.infer<typeof ReservationListSchema>;
