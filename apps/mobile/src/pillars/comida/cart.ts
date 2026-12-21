import {
  ORDER_ITEMS_MAX,
  ORDER_QUANTITY_MAX,
  type Dish,
  type Order,
  type OrderMode,
  type Restaurant,
} from '@lumen/contracts';
import { create } from 'zustand';

export interface CartLine {
  dishId: string;
  quantity: number;
  /** Nota para la cocina. */
  note: string;
}

interface Cart {
  /** El carrito es de un solo restaurante: pedir en otro lo vacía. */
  restaurantId: string | null;
  mode: OrderMode;
  lines: CartLine[];
}

const EMPTY: Cart = { restaurantId: null, mode: 'domicilio', lines: [] };

/** Carrito del pedido en curso. Solo vive en memoria: no guarda nada de la persona en el móvil. */
export const useCart = create<Cart>(() => EMPTY);

export const clearCart = () => useCart.setState(EMPTY);

export const setMode = (mode: OrderMode) => useCart.setState({ mode });

/** Pone un plato con su cantidad y su nota; con cantidad 0 lo quita. */
export function setLine(restaurantId: string, line: CartLine) {
  useCart.setState((cart) => {
    const same = cart.restaurantId === restaurantId;
    const others = same ? cart.lines.filter((l) => l.dishId !== line.dishId) : [];
    const lines = line.quantity > 0 ? [...others, line] : others;
    return { restaurantId: lines.length ? restaurantId : null, lines };
  });
}

export const canAddLine = (cart: Cart, restaurantId: string, dishId: string) =>
  cart.restaurantId !== restaurantId ||
  cart.lines.length < ORDER_ITEMS_MAX ||
  cart.lines.some((l) => l.dishId === dishId);

export const clampQuantity = (quantity: number) =>
  Math.min(Math.max(quantity, 0), ORDER_QUANTITY_MAX);

/** Repetir un pedido: sus platos que siguen en la carta, con las mismas notas. */
export function repeatOrder(order: Order) {
  const lines = order.items.flatMap((item) =>
    item.dishId ? [{ dishId: item.dishId, quantity: item.quantity, note: item.note }] : [],
  );
  useCart.setState({ restaurantId: order.restaurantId, mode: order.mode, lines });
}

export interface PricedLine extends CartLine {
  dish: Dish;
}

/**
 * El carrito con los precios de la carta de ahora: un plato que ya no está se cae. El total es
 * solo lo que se enseña; el que vale es el que calcula el servidor (céntimos enteros).
 */
export function priceCart(cart: Cart, restaurant: Restaurant) {
  const dishes = new Map(
    restaurant.sections.flatMap((section) => section.dishes).map((dish) => [dish.id, dish]),
  );
  const lines: PricedLine[] =
    cart.restaurantId === restaurant.id
      ? cart.lines.flatMap((line) => {
          const dish = dishes.get(line.dishId);
          return dish ? [{ ...line, dish }] : [];
        })
      : [];
  const mode = modeFor(cart.mode, restaurant);
  const subtotalCents = lines.reduce((sum, l) => sum + l.dish.priceCents * l.quantity, 0);
  const deliveryFeeCents = mode === 'domicilio' ? restaurant.deliveryFeeCents : 0;
  const count = lines.reduce((sum, l) => sum + l.quantity, 0);
  return {
    lines,
    mode,
    count,
    subtotalCents,
    deliveryFeeCents,
    totalCents: subtotalCents + deliveryFeeCents,
  };
}

/** La forma de recibir el pedido que se pidió, o la única que ofrece el restaurante. */
export function modeFor(wanted: OrderMode, restaurant: Pick<Restaurant, 'delivery' | 'pickup'>) {
  if (wanted === 'domicilio' && !restaurant.delivery) return 'recoger';
  if (wanted === 'recoger' && !restaurant.pickup) return 'domicilio';
  return wanted;
}
