import {
  ORDER_ITEMS_MAX,
  ORDER_QUANTITY_MAX,
  type Dish,
  type GroupOrder,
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
  /** Dónde entregar: se conserva entre pedidos mientras la app sigue abierta. */
  delivery: Delivery;
  /** Pedido de grupo al que se suma este carrito (COM-14); manda su entrega. */
  groupId: string | null;
}

export interface Delivery {
  address: string;
  instructions: string;
  contactless: boolean;
}

const EMPTY: Cart = {
  restaurantId: null,
  mode: 'domicilio',
  lines: [],
  delivery: { address: '', instructions: '', contactless: false },
  groupId: null,
};

/** Carrito del pedido en curso. Solo vive en memoria: no guarda nada de la persona en el móvil. */
export const useCart = create<Cart>(() => EMPTY);

/** Vacía el carrito tras pedir; la forma de pedir y la dirección se quedan para el siguiente. */
export const clearCart = () => useCart.setState({ restaurantId: null, lines: [], groupId: null });

/** Deja el carrito como al abrir la app. */
export const resetCart = () => useCart.setState(EMPTY);

export const setDelivery = (change: Partial<Delivery>) =>
  useCart.setState((cart) => ({ delivery: { ...cart.delivery, ...change } }));

export const setMode = (mode: OrderMode) => useCart.setState({ mode });

/** Sumar el carrito a un pedido de grupo; lo que hubiera de otro restaurante se vacía. */
export const joinGroup = (group: Pick<GroupOrder, 'id' | 'restaurantId'>) =>
  useCart.setState((cart) => ({
    groupId: group.id,
    restaurantId: group.restaurantId,
    lines: cart.restaurantId === group.restaurantId ? cart.lines : [],
  }));

export const leaveGroup = () => useCart.setState({ groupId: null });

/** Pone un plato con su cantidad y su nota; con cantidad 0 lo quita. */
export function setLine(restaurantId: string, line: CartLine) {
  useCart.setState((cart) => {
    const same = cart.restaurantId === restaurantId;
    const current = same ? cart.lines : [];
    const others = current.filter((l) => l.dishId !== line.dishId);
    // Cambiar la cantidad deja el plato en su sitio: la lista no salta bajo el dedo.
    const known = others.length < current.length;
    const kept = known
      ? current.map((l) => (l.dishId === line.dishId ? line : l))
      : [...others, line];
    const lines = line.quantity > 0 ? kept : others;
    // Pedir en otro restaurante saca el carrito del grupo, que es de uno solo.
    return {
      restaurantId: lines.length ? restaurantId : null,
      lines,
      groupId: same ? cart.groupId : null,
    };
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
  useCart.setState((cart) => ({
    restaurantId: order.restaurantId,
    mode: order.mode,
    lines,
    delivery:
      order.mode === 'domicilio'
        ? {
            address: order.address,
            instructions: order.instructions,
            contactless: order.contactless,
          }
        : cart.delivery,
  }));
}

export interface PricedLine extends CartLine {
  dish: Dish;
}

/**
 * El carrito con los precios de la carta de ahora: un plato que ya no está se cae. El total es
 * solo lo que se enseña; el que vale es el que calcula el servidor (céntimos enteros).
 */
export function priceCart(
  cart: Cart,
  restaurant: Restaurant,
  /** En un pedido de grupo la entrega es la del grupo y el envío solo lo paga la primera parte. */
  group?: Pick<GroupOrder, 'mode' | 'feePending'> | null,
) {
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
  const mode = group?.mode ?? modeFor(cart.mode, restaurant);
  const subtotalCents = lines.reduce((sum, l) => sum + l.dish.priceCents * l.quantity, 0);
  const paysFee = mode === 'domicilio' && (group?.feePending ?? true);
  const deliveryFeeCents = paysFee ? restaurant.deliveryFeeCents : 0;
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
