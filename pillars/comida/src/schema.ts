import type {
  Allergen,
  Business,
  Cuisine,
  Diet,
  IssueReason,
  IssueStatus,
  Occasion,
  OrderMode,
  PriceLevel,
} from '@lumen/contracts';
import { plain } from '@lumen/search';
import { and, gt, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { DAY_MS } from './localtime';

/** Esquema de Comida, en su propia base de datos (NFR-08). */
export const comida = pgSchema('comida');

const at = (name: string) => timestamp(name, { withTimezone: true });

export const restaurants = comida.table('restaurants', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  cuisine: text('cuisine').$type<Cuisine>().notNull(),
  priceLevel: integer('price_level').$type<PriceLevel>().notNull(),
  description: text('description').notNull(),
  address: text('address').notNull(),
  /** Minutos de cocina de un pedido normal. */
  prepMinutes: integer('prep_minutes').notNull(),
  deliveryFeeCents: integer('delivery_fee_cents').notNull(),
  delivery: boolean('delivery').notNull(),
  pickup: boolean('pickup').notNull(),
  /** Horario en minutos desde medianoche, hora local. Si cierra antes de abrir, pasa de medianoche. */
  opensAt: integer('opens_at').notNull(),
  closesAt: integer('closes_at').notNull(),
  position: integer('position').notNull(),
  active: boolean('active').notNull().default(true),
  /** Moderación lo ha retirado: no se enseña ni admite nada nuevo, y lo ya pagado se atiende. */
  removedAt: at('removed_at'),
  /** Plazas del comedor que se pueden reservar a la vez; 0 si no admite reservas (COM-18). */
  seats: integer('seats').notNull().default(0),
  /** Cuenta que lo dio de alta y lo gestiona (COM-28); los de prueba no tienen. */
  ownerId: uuid('owner_id'),
  /** Quién vende (NUC-06); nulo en los de prueba y en los que abrieron antes de que se pidiera. */
  business: jsonb('business').$type<Business>(),
  /** Descuento en la carta por reservar, en tanto por ciento; 0 si no ofrece (COM-19). */
  bookingDiscount: integer('booking_discount').notNull().default(0),
  /** En pausa no acepta pedidos, esté o no dentro de su horario. */
  paused: boolean('paused').notNull().default(false),
  /** Donde se busca, ya sin mayúsculas ni tildes: calcularlo en cada búsqueda era casi todo su coste. */
  plain: text('plain')
    .notNull()
    .generatedAlwaysAs((): SQL =>
      plain(sql`${restaurants.name} || ' ' || ${restaurants.description}`),
    ),
});

/** Los que se enseñan y admiten algo nuevo: ni cerrados ni retirados por moderación. */
export const LISTED = and(restaurants.active, isNull(restaurants.removedAt))!;

export const dishes = comida.table(
  'dishes',
  {
    id: uuid('id').primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    section: text('section').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    priceCents: integer('price_cents').notNull(),
    /** Declaración obligatoria: sin alérgenos se guarda la lista vacía, nunca un nulo (COM-23). */
    allergens: text('allergens').array().$type<Allergen[]>().notNull(),
    traces: text('traces').array().$type<Allergen[]>().notNull(),
    diets: text('diets').array().$type<Diet[]>().notNull(),
    position: integer('position').notNull(),
    available: boolean('available').notNull().default(true),
    plain: text('plain')
      .notNull()
      .generatedAlwaysAs((): SQL => plain(sql`${dishes.name} || ' ' || ${dishes.section}`)),
  },
  (t) => [
    index('dishes_restaurant_idx').on(t.restaurantId, t.position),
    check('dishes_price_positive', sql`${t.priceCents} > 0`),
  ],
);

/** Tiene algo que ofrecer: un plato a la venta o mesas. Sin nada, entrar no serviría (R6B-08). */
export const OFFERS = or(
  gt(restaurants.seats, 0),
  sql`exists (select 1 from ${dishes} where ${dishes.restaurantId} = ${restaurants.id} and ${dishes.available})`,
)!;

/** Direcciones guardadas de una persona (COM-33). */
export const addresses = comida.table(
  'addresses',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    label: text('label').notNull(),
    line: text('line').notNull(),
    instructions: text('instructions').notNull(),
    contactless: boolean('contactless').notNull(),
  },
  (t) => [index('addresses_owner_idx').on(t.ownerId)],
);

/**
 * Un cobro que se va a pedir a la Cartera (EST-40). Se escribe antes de cobrar y se borra con el
 * pedido guardado: si el servidor se para entre las dos cosas, queda aquí para devolver el dinero.
 * Si el pedido falla, el intento se anula y se conserva un tiempo: su clave ya no vale para pedir.
 */
export const orderIntents = comida.table(
  'order_intents',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    createdAt: at('created_at').notNull(),
    /** Este cobro ya no puede acabar en pedido: se devuelve. */
    voidedAt: at('voided_at'),
    /** Ya se ha devuelto, o no había nada que devolver. */
    settledAt: at('settled_at'),
  },
  (t) => [uniqueIndex('order_intents_key_idx').on(t.ownerId, t.idempotencyKey)],
);

/**
 * Pedidos. El estado no se guarda: sale de la hora del pedido (ver `timeline.ts`). Nombre, precios y
 * tiempos se copian del restaurante al pedir, para que el ticket no cambie si cambia la carta.
 */
export const orders = comida.table(
  'orders',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    restaurantName: text('restaurant_name').notNull(),
    mode: text('mode').$type<OrderMode>().notNull(),
    address: text('address').notNull(),
    instructions: text('instructions').notNull(),
    contactless: boolean('contactless').notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
    deliveryFeeCents: integer('delivery_fee_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
    prepMinutes: integer('prep_minutes').notNull(),
    /** Movimiento de la Cartera con el que se pagó. */
    paymentId: uuid('payment_id').notNull(),
    /** Clave de la operación: repetirla devuelve el mismo pedido. */
    idempotencyKey: uuid('idempotency_key').notNull(),
    createdAt: at('created_at').notNull(),
    cancelledAt: at('cancelled_at'),
    /** Lo que toca devolver por la cancelación y el movimiento con el que se devolvió. */
    refundCents: integer('refund_cents').notNull().default(0),
    refundId: uuid('refund_id'),
    /** Se canceló, pero su envío no se devolvió: lo sigue usando el resto del grupo (COM-14). */
    feeKept: boolean('fee_kept').notNull().default(false),
    /**
     * Al final no quedó nadie en el grupo y ese envío también se devuelve: la clave de la devolución,
     * que se escribe al decidirlo, y su movimiento.
     */
    feeRefundKey: uuid('fee_refund_key'),
    feeRefundId: uuid('fee_refund_id'),
    /** Liquidación en la que se pagó al restaurante (COM-29). */
    settlementId: uuid('settlement_id'),
    /** Lo canceló el restaurante, no quien pidió (COM-28). */
    rejected: boolean('rejected').notNull().default(false),
    /** Pedido de grupo del que es una parte (COM-14). */
    groupId: uuid('group_id'),
  },
  (t) => [
    uniqueIndex('orders_idempotency_idx').on(t.ownerId, t.idempotencyKey),
    index('orders_owner_idx').on(t.ownerId, t.id),
    index('orders_group_idx').on(t.groupId),
    index('orders_restaurant_idx').on(t.restaurantId, t.createdAt),
    index('orders_unsettled_idx')
      .on(t.restaurantId, t.id)
      .where(sql`${t.settlementId} is null`),
    index('orders_refund_pending_idx')
      .on(t.id)
      .where(sql`${t.refundCents} > 0 and ${t.refundId} is null`),
    // Con los dos, «devolución o envío pendiente» no recorre todos los pedidos.
    index('orders_fee_pending_idx')
      .on(t.id)
      .where(sql`${t.feeRefundKey} is not null and ${t.feeRefundId} is null`),
    index('orders_settlement_idx')
      .on(t.settlementId)
      .where(sql`${t.settlementId} is not null`),
    check('orders_total_positive', sql`${t.totalCents} > 0`),
  ],
);

export const orderItems = comida.table(
  'order_items',
  {
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    position: integer('position').notNull(),
    dishId: uuid('dish_id').notNull(),
    name: text('name').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    quantity: integer('quantity').notNull(),
    note: text('note').notNull(),
    /** Lo que se declaraba al pedirlo (COM-23); los pedidos de antes no lo guardaban. */
    allergens: text('allergens').array().$type<Allergen[]>(),
    traces: text('traces').array().$type<Allergen[]>(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.position] }),
    check('order_items_quantity_positive', sql`${t.quantity} > 0`),
  ],
);

/** Incidencia de un pedido entregado (COM-26): una por pedido. Lo devuelto queda en el pedido. */
export const issues = comida.table(
  'issues',
  {
    orderId: uuid('order_id')
      .primaryKey()
      .references(() => orders.id),
    reason: text('reason').$type<IssueReason>().notNull(),
    text: text('text').notNull(),
    /** Posiciones de los platos afectados. */
    positions: integer('positions').array().notNull(),
    createdAt: at('created_at').notNull(),
    /** Nacen devueltas las de antes de SEG-28 y las pequeñas de platos concretos. */
    status: text('status').$type<IssueStatus>().notNull().default('devuelta'),
    /** Cuándo rechazó el restaurante lo reclamado; sin fecha, pasó a soporte por no contestar. */
    rejectedAt: at('rejected_at'),
    /** Cuándo pasó a soporte: lo que se decida después lo decide LUMEN (R8A-03). */
    escalatedAt: at('escalated_at'),
    /** Cuándo se devolvió algo que hubo que revisar; lo devuelto en el acto no lleva fecha. */
    answeredAt: at('answered_at'),
    /** Cuándo y por qué soporte no lo devolvió. */
    deniedAt: at('denied_at'),
    answer: text('answer').notNull().default(''),
    /** Lo que el restaurante le explicó a soporte al no estar de acuerdo. */
    venueAnswer: text('venue_answer').notNull().default(''),
  },
  (t) => [
    index('issues_open_idx')
      .on(t.status)
      .where(sql`${t.status} in ('revision', 'soporte')`),
  ],
);

/** El pedido tiene una incidencia sin resolver: aún puede devolverse, todo o en parte (SEG-28). */
export const CLAIMED = sql`exists (select 1 from ${issues} where ${issues.orderId} = ${orders.id} and ${issues.status} in ('revision', 'soporte'))`;

/** Se devolvió entero porque no llegó. */
export const NEVER_ARRIVED = sql`exists (select 1 from ${issues} where ${issues.orderId} = ${orders.id} and ${issues.reason} = 'no-llego' and ${issues.status} = 'devuelta' and ${orders.refundCents} = ${orders.totalCents})`;

/** Puede seguir en cocina: sin cancelar y de hace menos de un día, tarde lo que tarde el restaurante. */
export const maybeCooking = (now: Date) =>
  and(isNull(orders.cancelledAt), gt(orders.createdAt, new Date(now.getTime() - DAY_MS)));

/** Liquidaciones al dueño del restaurante (COM-29). Lo calculado no se edita. */
export const settlements = comida.table(
  'settlements',
  {
    id: uuid('id').primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    payeeId: uuid('payee_id').notNull(),
    orders: integer('orders').notNull(),
    grossCents: integer('gross_cents').notNull(),
    commissionCents: integer('commission_cents').notNull(),
    netCents: integer('net_cents').notNull(),
    createdAt: at('created_at').notNull(),
    /** Movimiento de la Cartera con el que se ingresó; vacío si aún está por ingresar. */
    payoutId: uuid('payout_id'),
  },
  (t) => [index('settlements_restaurant_idx').on(t.restaurantId, t.id)],
);

/** La marca de una persona sobre un restaurante: guardado o recomendado. */
const markColumns = () => ({
  ownerId: uuid('owner_id').notNull(),
  restaurantId: uuid('restaurant_id')
    .notNull()
    .references(() => restaurants.id),
  createdAt: at('created_at').notNull(),
});

/** Restaurantes guardados (COM-07). */
export const favorites = comida.table('favorites', markColumns(), (t) => [
  primaryKey({ columns: [t.ownerId, t.restaurantId] }),
]);

/** Listas propias de restaurantes (COM-07); `shared` las abre a quien tenga el enlace. */
export const foodLists = comida.table(
  'food_lists',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    shared: boolean('shared').notNull().default(false),
    /** Moderación la ha retirado: solo la ve quien la hizo. */
    removedAt: at('removed_at'),
    createdAt: at('created_at').notNull(),
  },
  (t) => [index('food_lists_owner_idx').on(t.ownerId, t.id)],
);

export const foodListItems = comida.table(
  'food_list_items',
  {
    listId: uuid('list_id')
      .notNull()
      .references(() => foodLists.id, { onDelete: 'cascade' }),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    createdAt: at('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.restaurantId] })],
);

/** Reseñas verificadas (COM-06): una por persona y restaurante, que se puede cambiar. */
export const reviews = comida.table(
  'reviews',
  {
    id: uuid('id').primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    authorId: uuid('author_id').notNull(),
    stars: integer('stars').notNull(),
    text: text('text').notNull(),
    /** Respuesta pública del restaurante (EMP-05). */
    reply: text('reply'),
    updatedAt: at('updated_at').notNull(),
    /** Retirada por moderación: nadie la ve ni cuenta en la media. */
    removedAt: at('removed_at'),
    /** Respuesta retirada por moderación: no se ve y el restaurante no puede poner otra. */
    replyRemovedAt: at('reply_removed_at'),
    /** Quien la escribió tiene una medida de moderación: ni se ve ni cuenta en la media. */
    authorOut: boolean('author_out').notNull().default(false),
    /**
     * Borrada por quien la escribió, ya sin su texto. La fila se queda para que, si vuelve a escribir,
     * sea la misma reseña y no se libre de lo que se le denunció.
     */
    deletedAt: at('deleted_at'),
  },
  (t) => [
    uniqueIndex('reviews_author_idx').on(t.restaurantId, t.authorId),
    check('reviews_stars_range', sql`${t.stars} between 1 and 5`),
  ],
);

/** Quién pide mesa, dónde, qué día, a qué hora y para cuántos: lo comparten reservas y esperas. */
const tableSlot = () => ({
  ownerId: uuid('owner_id').notNull(),
  restaurantId: uuid('restaurant_id')
    .notNull()
    .references(() => restaurants.id),
  day: text('day').notNull(),
  minutes: integer('minutes').notNull(),
  partySize: integer('party_size').notNull(),
});

/**
 * Reservas de mesa (COM-18). Día y minutos son los del reloj del restaurante, tal como los ve
 * quien reserva: así no hay cambios de hora que mover.
 */
export const reservations = comida.table(
  'reservations',
  {
    id: uuid('id').primaryKey(),
    ...tableSlot(),
    occasion: text('occasion').$type<Occasion>().notNull(),
    notes: text('notes').notNull(),
    /** Descuento que ofrecía el restaurante al reservar: el que vale para esta mesa (COM-19). */
    discountPercent: integer('discount_percent').notNull().default(0),
    createdAt: at('created_at').notNull(),
    cancelledAt: at('cancelled_at'),
    /** La canceló el restaurante (esa mesa, o al cerrar), no quien reservó. */
    byVenue: boolean('venue_closed').notNull().default(false),
    /** La canceló LUMEN al cerrar la cuenta de quien reservó: se le dice al restaurante. */
    byLumen: boolean('by_lumen').notNull().default(false),
    /** El restaurante dice que no se presentó nadie: esa mesa no da derecho a reseñar. */
    noShow: boolean('no_show').notNull().default(false),
  },
  (t) => [
    index('reservations_restaurant_idx').on(t.restaurantId, t.day),
    index('reservations_owner_idx').on(t.ownerId, t.day),
    check('reservations_party_positive', sql`${t.partySize} > 0`),
  ],
);

/** Quien espera a que quede sitio en una hora llena (COM-31). No guarda notas ni ocasión. */
export const waitlist = comida.table(
  'waitlist',
  {
    id: uuid('id').primaryKey(),
    ...tableSlot(),
    createdAt: at('created_at').notNull(),
    /** Desde cuándo se sabe que hay sitio; nulo mientras la hora sigue llena. */
    freeSince: at('free_since'),
  },
  (t) => [
    uniqueIndex('waitlist_owner_slot_idx').on(t.ownerId, t.restaurantId, t.day, t.minutes),
    check('waitlist_party_positive', sql`${t.partySize} > 0`),
  ],
);

/** Restaurantes que una persona recomienda a quienes la siguen (COM-08). Es público a propósito. */
export const recommendations = comida.table('recommendations', markColumns(), (t) => [
  primaryKey({ columns: [t.ownerId, t.restaurantId] }),
  index('recommendations_restaurant_idx').on(t.restaurantId),
]);

/** Pedidos de grupo (COM-14): quien lo abre fija restaurante, forma de entrega y dirección. */
export const groupOrders = comida.table('group_orders', {
  id: uuid('id').primaryKey(),
  restaurantId: uuid('restaurant_id')
    .notNull()
    .references(() => restaurants.id),
  hostId: uuid('host_id').notNull(),
  mode: text('mode').$type<OrderMode>().notNull(),
  address: text('address').notNull(),
  createdAt: at('created_at').notNull(),
  closedAt: at('closed_at'),
});
