import {
  ORDER_ITEMS_MAX,
  type Address,
  type Dish,
  type GroupOrder,
  type Order,
  type OrderMode,
  type Restaurant,
} from '@lumen/contracts';
import { create } from 'zustand';
import { onSignOut } from '@/state/session';

export interface CartLine {
  dishId: string;
  /** Para decir cuál falta si el plato sale de la carta. */
  name: string;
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
  /** La dirección guardada de la que sale; `null` si se escribió a mano. */
  addressId: string | null;
  /** Pedido de grupo al que se suma este carrito (COM-14); manda su dirección. */
  groupId: string | null;
  /** Cómo entregar la parte del grupo: a esa puerta no le valen las instrucciones de la propia casa. */
  part: Handover;
  /** Platos de un pedido repetido que ya no están en la carta. */
  gone: string[];
}

/** Lo que tiene que saber quien trae el pedido al llegar. */
export interface Handover {
  instructions: string;
  contactless: boolean;
}

export interface Delivery extends Handover {
  address: string;
}

const NO_HANDOVER: Handover = { instructions: '', contactless: false };

const NO_DELIVERY: Delivery = { address: '', ...NO_HANDOVER };

const EMPTY: Cart = {
  restaurantId: null,
  mode: 'domicilio',
  lines: [],
  delivery: NO_DELIVERY,
  addressId: null,
  groupId: null,
  part: NO_HANDOVER,
  gone: [],
};

/** Carrito del pedido en curso. Solo vive en memoria: no guarda nada de la persona en el móvil. */
export const useCart = create<Cart>(() => EMPTY);

/** Vacía el carrito tras pedir; la forma de pedir y la dirección se quedan para el siguiente. */
export const clearCart = () =>
  useCart.setState({ restaurantId: null, lines: [], groupId: null, gone: [] });

/** Quita lo que ya se pidió en una compra anterior; lo que se añadió después se queda (R10B-03). */
export function dropOrdered(order: Pick<Order, 'items' | 'restaurantId'>) {
  useCart.setState((cart) => {
    if (cart.restaurantId !== order.restaurantId) return cart;
    const lines = cart.lines.flatMap((line) => {
      const ordered = order.items.find((item) => item.dishId === line.dishId)?.quantity ?? 0;
      const quantity = line.quantity - ordered;
      return quantity > 0 ? { ...line, quantity } : [];
    });
    return lines.length ? { lines } : { restaurantId: null, lines, groupId: null, gone: [] };
  });
}

/** Deja el carrito como al abrir la app. */
export const resetCart = () => useCart.setState(EMPTY);
onSignOut(resetCart);

export const setDelivery = (change: Partial<Delivery>) =>
  useCart.setState((cart) => ({
    delivery: { ...cart.delivery, ...change },
    addressId: change.address === undefined ? cart.addressId : null,
  }));

/** Entregar en una dirección guardada. */
export const deliverTo = ({ id, line, instructions, contactless }: Address) =>
  useCart.setState({ delivery: { address: line, instructions, contactless }, addressId: id });

/**
 * Pone al día la entrega con las direcciones guardadas: con una sola, es esa mientras no haya otra
 * puesta; la que se borró deja de valer, para no pagar un pedido que va a la casa anterior (R7A-01).
 */
export function syncAddresses(saved: Address[]) {
  const { addressId, delivery } = useCart.getState();
  const gone = addressId !== null && !saved.some(({ id }) => id === addressId);
  if (delivery.address && !gone) return;
  if (saved.length === 1) deliverTo(saved[0]!);
  else if (gone) useCart.setState({ delivery: NO_DELIVERY, addressId: null });
}

export const setPart = (change: Partial<Handover>) =>
  useCart.setState((cart) => ({ part: { ...cart.part, ...change } }));

export const setMode = (mode: OrderMode) => useCart.setState({ mode });

/**
 * Sumar el carrito a un pedido de grupo; lo que hubiera de otro restaurante se vacía. Quien lo abrió
 * lo recibe en la dirección que puso, con sus instrucciones si no la ha cambiado; los demás, sin ninguna.
 */
export const joinGroup = (group: Pick<GroupOrder, 'id' | 'restaurantId' | 'host' | 'address'>) =>
  useCart.setState((cart) => ({
    groupId: group.id,
    part: cart.groupId === group.id ? cart.part : handoverOf(cart, group),
    restaurantId: group.restaurantId,
    lines: cart.restaurantId === group.restaurantId ? cart.lines : [],
    gone: [],
  }));

const handoverOf = (
  { delivery: { address, instructions, contactless } }: Cart,
  group: Pick<GroupOrder, 'host' | 'address'>,
): Handover =>
  group.host && address.trim() === group.address ? { instructions, contactless } : NO_HANDOVER;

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
      gone: same ? cart.gone : [],
    };
  });
}

export const canAddLine = (cart: Cart, restaurantId: string, dishId: string) =>
  cart.restaurantId !== restaurantId ||
  cart.lines.length < ORDER_ITEMS_MAX ||
  cart.lines.some((l) => l.dishId === dishId);

/**
 * Repetir un pedido: sus platos que siguen en la carta, con las mismas notas. Es un pedido propio:
 * deja el grupo en el que estuviera el carrito y, si el repetido fue de grupo, no se lleva su
 * dirección, que es la de quien lo abrió. La de un pedido antiguo ya se ha borrado: vale la del carrito.
 */
export function repeatOrder(order: Order) {
  const lines = order.items.flatMap(({ dishId, name, quantity, note }) =>
    dishId ? [{ dishId, name, quantity, note }] : [],
  );
  const ownAddress = order.mode === 'domicilio' && !!order.address && !order.groupId;
  const gone = order.items.flatMap((item) => (item.dishId ? [] : [item.name]));
  useCart.setState((cart) => ({
    restaurantId: order.restaurantId,
    mode: order.mode,
    lines,
    groupId: null,
    gone,
    delivery: ownAddress
      ? {
          address: order.address,
          instructions: order.instructions,
          contactless: order.contactless,
        }
      : cart.delivery,
    addressId: ownAddress ? null : cart.addressId,
  }));
}

export interface PricedLine extends CartLine {
  dish: Dish;
}

/**
 * El carrito con los precios de la carta de ahora: un plato que ya no está se cae y se dice. El total es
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
  const wanted = cart.restaurantId === restaurant.id ? cart.lines : [];
  const lines: PricedLine[] = wanted.flatMap((line) => {
    const dish = dishes.get(line.dishId);
    return dish ? [{ ...line, dish }] : [];
  });
  const missing = wanted.filter((line) => !dishes.has(line.dishId)).map((line) => line.name);
  const mode = group?.mode ?? modeFor(cart.mode, restaurant);
  const subtotalCents = lines.reduce((sum, l) => sum + l.dish.priceCents * l.quantity, 0);
  const paysFee = mode === 'domicilio' && (group?.feePending ?? true);
  const deliveryFeeCents = paysFee ? restaurant.deliveryFeeCents : 0;
  const count = lines.reduce((sum, l) => sum + l.quantity, 0);
  return {
    lines,
    /** Lo que se quería y ya no se puede pedir. */
    gone: [...cart.gone, ...missing],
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
