import {
  type ReviewReply,
  ComidaHomeSchema,
  GroupOrderSchema,
  type GroupOrderCreate,
  AddressListSchema,
  AddressSchema,
  AvailabilitySchema,
  OrderListSchema,
  PlacedPurchaseSchema,
  OrderSchema,
  ReservationListSchema,
  FoodListDetailSchema,
  FoodListsSchema,
  ReservationSchema,
  WaitlistSchema,
  RestaurantListSchema,
  RestaurantSchema,
  SellerIdentitySchema,
  ReviewListSchema,
  DayBookingsSchema,
  VenueOrdersSchema,
  OwnedDishSchema,
  OwnedRestaurantListSchema,
  OwnedRestaurantSchema,
  RestaurantPanelSchema,
  SettlementListSchema,
  SettlementSchema,
  VenueSchema,
  type AddressInput,
  type DishInput,
  type OwnedRestaurantInput,
  type OrderCreate,
  type OrderIssueInput,
  type ReservationCreate,
  type ReservationUpdate,
  type WaitlistJoin,
  type RestaurantQuery,
  type ReviewInput,
  type ReviewListQuery,
  type ReviewReport,
  type ClaimAnswer,
} from '@lumen/contracts';
import { toQuery } from '@/api/query';
import { authedRequest } from '@/state/session';

const BASE = '/v1/comida';
const id = encodeURIComponent;

/** Restaurantes con su carta, reseñas y reservas, direcciones guardadas y pedidos. */
export const comidaApi = {
  restaurants: (query: RestaurantQuery) =>
    authedRequest(`${BASE}/restaurants${toQuery(query)}`, { schema: RestaurantListSchema }),
  restaurant: (restaurantId: string) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}`, { schema: RestaurantSchema }),
  /** Quién hay detrás de un restaurante. */
  seller: (restaurantId: string) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/business`, {
      schema: SellerIdentitySchema,
    }),
  addresses: () => authedRequest(`${BASE}/addresses`, { schema: AddressListSchema }),
  saveAddress: (body: AddressInput) =>
    authedRequest(`${BASE}/addresses`, { method: 'POST', body, schema: AddressSchema }),
  deleteAddress: (addressId: string) =>
    authedRequest(`${BASE}/addresses/${id(addressId)}`, { method: 'DELETE' }),
  /** Los últimos, o los anteriores a uno que ya se ve. */
  orders: (before?: string) =>
    authedRequest(`${BASE}/orders${toQuery({ before })}`, { schema: OrderListSchema }),
  /** Para las portadas: basta con lo último. */
  recentOrders: () => authedRequest(`${BASE}/orders?limit=5`, { schema: OrderListSchema }),
  order: (orderId: string) =>
    authedRequest(`${BASE}/orders/${id(orderId)}`, { schema: OrderSchema }),
  placed: (key: string) =>
    authedRequest(`${BASE}/purchases/${id(key)}`, { schema: PlacedPurchaseSchema }),
  createOrder: (body: OrderCreate) =>
    authedRequest(`${BASE}/orders`, { method: 'POST', body, schema: OrderSchema }),
  cancelOrder: (orderId: string, expectedRefundCents: number) =>
    authedRequest(`${BASE}/orders/${id(orderId)}/cancellation`, {
      method: 'POST',
      body: { expectedRefundCents },
      schema: OrderSchema,
    }),
  reportOrder: (orderId: string, body: OrderIssueInput) =>
    authedRequest(`${BASE}/orders/${id(orderId)}/issue`, {
      method: 'POST',
      body,
      schema: OrderSchema,
    }),
  home: () => authedRequest(`${BASE}/home`, { schema: ComidaHomeSchema }),
  setRecommended: (restaurantId: string, recommended: boolean) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/recommendation`, {
      method: recommended ? 'PUT' : 'DELETE',
    }),
  setBookingDiscount: (restaurantId: string, percent: number) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/discount`, {
      method: 'PUT',
      body: { percent },
    }),
  openGroup: (body: GroupOrderCreate) =>
    authedRequest(`${BASE}/groups`, { method: 'POST', body, schema: GroupOrderSchema }),
  group: (groupId: string) =>
    authedRequest(`${BASE}/groups/${id(groupId)}`, { schema: GroupOrderSchema }),
  closeGroup: (groupId: string) =>
    authedRequest(`${BASE}/groups/${id(groupId)}/close`, { method: 'POST' }),
  favorites: () => authedRequest(`${BASE}/favorites`, { schema: RestaurantListSchema }),
  setFavorite: (restaurantId: string, favorite: boolean) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/favorite`, {
      method: favorite ? 'PUT' : 'DELETE',
    }),
  reviews: (restaurantId: string, query: ReviewListQuery = {}) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/reviews${toQuery(query)}`, {
      schema: ReviewListSchema,
    }),
  saveReview: (restaurantId: string, body: ReviewInput) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/review`, {
      method: 'PUT',
      body,
      schema: ReviewListSchema,
    }),
  deleteReview: (restaurantId: string) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/review`, { method: 'DELETE' }),
  /** Con `reservation`, las plazas de esa reserva propia cuentan como libres. */
  availability: (restaurantId: string, date: string, party: number, reservation?: string) =>
    authedRequest(
      `${BASE}/restaurants/${id(restaurantId)}/availability${toQuery({ date, party: String(party), ...(reservation ? { reservation } : {}) })}`,
      { schema: AvailabilitySchema },
    ),
  reservations: () => authedRequest(`${BASE}/reservations`, { schema: ReservationListSchema }),
  reserve: (body: ReservationCreate) =>
    authedRequest(`${BASE}/reservations`, { method: 'POST', body, schema: ReservationSchema }),
  changeReservation: (reservationId: string, body: ReservationUpdate) =>
    authedRequest(`${BASE}/reservations/${id(reservationId)}`, {
      method: 'PUT',
      body,
      schema: ReservationSchema,
    }),
  lists: () => authedRequest(`${BASE}/lists`, { schema: FoodListsSchema }),
  createList: (name: string) =>
    authedRequest(`${BASE}/lists`, { method: 'POST', body: { name }, schema: FoodListsSchema }),
  list: (listId: string) =>
    authedRequest(`${BASE}/lists/${id(listId)}`, { schema: FoodListDetailSchema }),
  removeList: (listId: string) =>
    authedRequest(`${BASE}/lists/${id(listId)}`, { method: 'DELETE' }),
  shareList: (listId: string, shared: boolean) =>
    authedRequest(`${BASE}/lists/${id(listId)}/sharing`, { method: 'PUT', body: { shared } }),
  setInList: (listId: string, restaurantId: string, on: boolean) =>
    authedRequest(`${BASE}/lists/${id(listId)}/restaurants/${id(restaurantId)}`, {
      method: on ? 'PUT' : 'DELETE',
    }),
  waitlist: () => authedRequest(`${BASE}/waitlist`, { schema: WaitlistSchema }),
  joinWaitlist: (body: WaitlistJoin) =>
    authedRequest(`${BASE}/waitlist`, { method: 'POST', body, schema: WaitlistSchema }),
  leaveWaitlist: (entryId: string) =>
    authedRequest(`${BASE}/waitlist/${id(entryId)}`, { method: 'DELETE' }),
  cancelReservation: (reservationId: string) =>
    authedRequest(`${BASE}/reservations/${id(reservationId)}/cancellation`, {
      method: 'POST',
      schema: ReservationSchema,
    }),
  /* Lado de quien gestiona un restaurante (COM-28, EMP-05). */
  myRestaurants: () =>
    authedRequest(`${BASE}/owner/restaurants`, { schema: OwnedRestaurantListSchema }),
  openRestaurant: (body: OwnedRestaurantInput) =>
    authedRequest(`${BASE}/owner/restaurants`, {
      method: 'POST',
      body,
      schema: OwnedRestaurantSchema,
    }),
  venue: (restaurantId: string) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/venue`, { schema: VenueSchema }),
  setVenue: (restaurantId: string, body: OwnedRestaurantInput) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/venue`, { method: 'PUT', body }),
  setPaused: (restaurantId: string, paused: boolean) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/pause`, {
      method: 'PUT',
      body: { paused },
    }),
  closeVenue: (restaurantId: string) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}`, { method: 'DELETE' }),
  cancelBooking: (reservationId: string) =>
    authedRequest(`${BASE}/owner/reservations/${id(reservationId)}/cancellation`, {
      method: 'POST',
    }),
  /** Dice si quien reservó se presentó. */
  setAttendance: (reservationId: string, came: boolean) =>
    authedRequest(`${BASE}/owner/reservations/${id(reservationId)}/attendance`, {
      method: 'PUT',
      body: { came },
    }),
  panel: (restaurantId: string) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}`, {
      schema: RestaurantPanelSchema,
    }),
  /** Los pedidos del local, el último primero; con `before`, los anteriores a ese. */
  venueOrders: (restaurantId: string, before?: string) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/orders${toQuery({ before })}`, {
      schema: VenueOrdersSchema,
    }),
  dayBookings: (restaurantId: string, date: string) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/bookings${toQuery({ date })}`, {
      schema: DayBookingsSchema,
    }),
  settlements: (restaurantId: string, before?: string) =>
    authedRequest(
      `${BASE}/owner/restaurants/${id(restaurantId)}/settlements${toQuery({ before })}`,
      {
        schema: SettlementListSchema,
      },
    ),
  settle: (restaurantId: string) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/settlements`, {
      method: 'POST',
      schema: SettlementSchema,
    }),
  addDish: (restaurantId: string, body: DishInput) =>
    authedRequest(`${BASE}/owner/restaurants/${id(restaurantId)}/dishes`, {
      method: 'POST',
      body,
      schema: OwnedDishSchema,
    }),
  updateDish: (dishId: string, body: DishInput) =>
    authedRequest(`${BASE}/owner/dishes/${id(dishId)}`, { method: 'PUT', body }),
  setDishAvailable: (dishId: string, available: boolean) =>
    authedRequest(`${BASE}/owner/dishes/${id(dishId)}/availability`, {
      method: 'PUT',
      body: { available },
    }),
  removeDish: (dishId: string) =>
    authedRequest(`${BASE}/owner/dishes/${id(dishId)}`, { method: 'DELETE' }),
  rejectOrder: (orderId: string) =>
    authedRequest(`${BASE}/owner/orders/${id(orderId)}/rejection`, { method: 'POST' }),
  answerClaim: (orderId: string, body: ClaimAnswer) =>
    authedRequest(`${BASE}/owner/orders/${id(orderId)}/claim`, {
      method: 'POST',
      body,
    }),
  reportReview: (reviewId: string, body: ReviewReport) =>
    authedRequest(`${BASE}/reviews/${id(reviewId)}/report`, { method: 'POST', body }),
  reportReply: (reviewId: string, body: ReviewReport) =>
    authedRequest(`${BASE}/reviews/${id(reviewId)}/reply/report`, { method: 'POST', body }),
  reportVenue: (restaurantId: string, body: ReviewReport) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/report`, { method: 'POST', body }),
  reportList: (listId: string, body: ReviewReport) =>
    authedRequest(`${BASE}/lists/${id(listId)}/report`, { method: 'POST', body }),
  replyReview: (reviewId: string, body: ReviewReply) =>
    authedRequest(`${BASE}/owner/reviews/${id(reviewId)}/reply`, { method: 'PUT', body }),
};
