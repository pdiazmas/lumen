import {
  PURCHASE_LINES_MAX,
  PURCHASE_QUANTITY_MAX,
  type CartItem,
  type PurchaseLine,
  type Shop,
} from '@lumen/contracts';
import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';
import { secureValue } from '@/state/secureValue';
import { onSignOut, useSession } from '@/state/session';

/** Una línea del carrito, con el precio que tenía al añadirla: si cambia, se dice. */
export interface CartLine {
  variantId: string;
  quantity: number;
  seenCents: number;
}

/** A quién y dónde. Solo vive en memoria: la próxima vez se propone la del último pedido. */
export interface Shipping {
  recipient: string;
  street: string;
  postcode: string;
  city: string;
}

/** Un pago del que no ha llegado respuesta: hasta saber qué pasó, se repite con la misma clave. */
interface PendingPayment {
  key: string;
  /** Qué se compraba y por cuánto, para reconocer el mismo pago. */
  what: string;
}

interface Cart {
  lines: CartLine[];
  shipping: Shipping;
  pending: PendingPayment | null;
}

/** Lo que se guarda en el móvil, corto porque el llavero admite poco: ni nombres ni direcciones. */
type SavedCart = { accountId: string; lines: [string, number, number][] };
type SavedPayment = { accountId: string } & PendingPayment;
const savedCart = secureValue<SavedCart>('lumen.tienda.carrito');
const savedPayment = secureValue<SavedPayment>('lumen.tienda.pago');

const NO_SHIPPING: Shipping = { recipient: '', street: '', postcode: '', city: '' };
const EMPTY: Cart = { lines: [], shipping: NO_SHIPPING, pending: null };

/**
 * El carrito de la Tienda, que puede llevar productos de varias tiendas. Se guarda en el llavero con
 * su cuenta y se borra al cerrar sesión. Precios y existencias los dice siempre el servidor.
 */
export const useShopCart = create<Cart>(() => EMPTY);

const accountId = () => useSession.getState().account?.id;
/** Guardar es una comodidad: si el llavero falla, el carrito sigue en memoria. */
const quietly = (work: Promise<unknown>) => work.catch(() => undefined);

export function resetShopCart() {
  useShopCart.setState(EMPTY);
  void quietly(savedCart.clear());
  void quietly(savedPayment.clear());
}
onSignOut(resetShopCart);

let restoredFor: string | undefined;
/** Recupera el carrito de esta cuenta al abrir la app; lo que ya se haya añadido antes manda. */
export async function restoreShopCart() {
  const id = accountId();
  if (!id || restoredFor === id) return;
  restoredFor = id;
  const [cart, payment] = await Promise.all([
    savedCart.load().catch(() => null),
    savedPayment.load().catch(() => null),
  ]);
  if (accountId() !== id) return;
  useShopCart.setState((now) => ({
    lines:
      now.lines.length || cart?.accountId !== id
        ? now.lines
        : cart.lines.map(([variantId, quantity, seenCents]) => ({
            variantId,
            quantity,
            seenCents,
          })),
    pending:
      now.pending ?? (payment?.accountId === id ? { key: payment.key, what: payment.what } : null),
  }));
}
void restoreShopCart();
useSession.subscribe((now, before) => {
  if (now.account?.id === before.account?.id) return;
  if (!now.account) restoredFor = undefined;
  void restoreShopCart();
});

useShopCart.subscribe(({ lines }, before) => {
  const id = accountId();
  if (!id || lines === before.lines) return;
  void quietly(
    savedCart.save({
      accountId: id,
      lines: lines.map((line) => [line.variantId, line.quantity, line.seenCents]),
    }),
  );
});

export const setShipping = (change: Partial<Shipping>) =>
  useShopCart.setState(({ shipping }) => ({ shipping: { ...shipping, ...change } }));

/** Cambia la cantidad de una línea sin moverla de sitio; con 0 la quita. */
export const setQuantity = (variantId: string, quantity: number) =>
  useShopCart.setState(({ lines }) => ({
    lines: lines.flatMap((line) => {
      if (line.variantId !== variantId) return [line];
      return quantity > 0 ? [{ ...line, quantity }] : [];
    }),
  }));

/** Añade una unidad, sin pasar de las que quedan. */
export const addToCart = (option: { id: string; stock: number }, seenCents: number) =>
  useShopCart.setState(({ lines }) => {
    const known = lines.find((line) => line.variantId === option.id);
    if (!known) return { lines: [...lines, { variantId: option.id, quantity: 1, seenCents }] };
    const quantity = Math.min(known.quantity + 1, PURCHASE_QUANTITY_MAX, option.stock);
    return { lines: lines.map((line) => (line === known ? { ...line, quantity } : line)) };
  });

/** Quita del carrito lo que se acaba de pagar y deja lo demás, también lo añadido mientras tanto. */
export const dropBought = (bought: { variantId: string; quantity: number }[]) =>
  useShopCart.setState(({ lines }) => {
    const paid = new Map(bought.map((line) => [line.variantId, line.quantity]));
    return {
      lines: lines.flatMap((line) => {
        const quantity = line.quantity - (paid.get(line.variantId) ?? 0);
        return quantity > 0 ? [{ ...line, quantity }] : [];
      }),
    };
  });

export const cartIsFull = (lines: CartLine[], variantId: string) =>
  lines.length >= PURCHASE_LINES_MAX && !lines.some((line) => line.variantId === variantId);

/**
 * La clave de un pago. Se guarda antes de enviarlo: si se pierde la respuesta o se cierra la app,
 * el mismo pago sale otra vez con la misma clave y el servidor no lo cobra dos veces (TIE-03).
 */
export async function paymentKey(lines: PurchaseLine[], totalCents: number): Promise<string> {
  const what = `${totalCents}:${lines.map((l) => `${l.variantId}*${l.quantity}`).join()}`;
  const { pending } = useShopCart.getState();
  if (pending?.what === what) return pending.key;
  const next = { key: randomUUID(), what };
  useShopCart.setState({ pending: next });
  const id = accountId();
  if (id) await quietly(savedPayment.save({ accountId: id, ...next }));
  return next.key;
}

/** Ya se sabe qué pasó con el pago: la siguiente compra lleva otra clave. */
export function forgetPayment() {
  useShopCart.setState({ pending: null });
  void quietly(savedPayment.clear());
}

/** Lo que se compraba en un pago pendiente. */
export const linesOf = ({ what }: PendingPayment) =>
  what
    .slice(what.indexOf(':') + 1)
    .split(',')
    .map((line) => {
      const [variantId = '', quantity] = line.split('*');
      return { variantId, quantity: Number(quantity) };
    });

export interface PricedLine extends CartItem {
  quantity: number;
  /** Lo que costaba al añadirlo, si ahora cuesta otra cosa. */
  wasCents: number | null;
}
export interface CartGroup {
  shop: Shop;
  lines: PricedLine[];
}

/**
 * El carrito con lo que dice el servidor ahora, por tiendas. La cantidad no pasa de lo que queda. Lo
 * agotado y lo que ya no se vende va aparte, para enseñarlo en vez de hacerlo desaparecer.
 */
export function priceShopCart(lines: CartLine[], items: CartItem[]) {
  const known = new Map(items.map((item) => [item.variantId, item]));
  const groups = new Map<string, CartGroup>();
  const valid: PurchaseLine[] = [];
  const soldOut: CartItem[] = [];
  /** Lo que ya no está a la venta: el servidor ni siquiera dice cómo se llamaba. */
  const gone: string[] = [];
  let reduced = false;
  for (const line of lines) {
    const item = known.get(line.variantId);
    if (!item) {
      gone.push(line.variantId);
      continue;
    }
    if (item.stock <= 0) {
      soldOut.push(item);
      continue;
    }
    const quantity = Math.min(line.quantity, item.stock);
    reduced ||= quantity < line.quantity;
    valid.push({ variantId: line.variantId, quantity });
    const group = groups.get(item.shop.id) ?? { shop: item.shop, lines: [] };
    // Sin precio visto (compra directa) no hay con qué comparar.
    const wasCents = line.seenCents && line.seenCents !== item.priceCents ? line.seenCents : null;
    group.lines.push({ ...item, quantity, wasCents });
    groups.set(item.shop.id, group);
  }
  const all = [...groups.values()];
  const subtotalCents = all
    .flatMap((group) => group.lines)
    .reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  const shippingCents = all.reduce((sum, group) => sum + group.shop.shippingCents, 0);
  return {
    groups: all,
    lines: valid,
    soldOut,
    gone,
    reduced,
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
  };
}
export type PricedCart = ReturnType<typeof priceShopCart>;
