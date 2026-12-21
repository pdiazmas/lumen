import { z } from 'zod';
import { CentsSchema, IdempotencyKeySchema } from './banco';
import { IdSchema, IsoDateTimeSchema } from './common';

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
