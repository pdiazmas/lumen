import {
  PURCHASE_LINES_MAX,
  PURCHASE_QUANTITY_MAX,
  type CartItem,
  type PurchaseLine,
  type Shop,
} from '@lumen/contracts';
import { create } from 'zustand';
import { onSignOut } from '@/state/session';

interface Cart {
  lines: PurchaseLine[];
  /** A quién y dónde: se conserva entre compras mientras la app sigue abierta. */
  recipient: string;
  address: string;
}

const EMPTY: Cart = { lines: [], recipient: '', address: '' };

/**
 * El carrito de la Tienda, que puede llevar productos de varias tiendas. Solo vive en memoria: no
 * guarda nada de la persona en el móvil. Precios y existencias los dice siempre el servidor.
 */
export const useShopCart = create<Cart>(() => EMPTY);

export const resetShopCart = () => useShopCart.setState(EMPTY);
onSignOut(resetShopCart);
export const emptyShopCart = () => useShopCart.setState({ lines: [] });
export const setShipping = (change: Partial<Pick<Cart, 'recipient' | 'address'>>) =>
  useShopCart.setState(change);

/** Cambia la cantidad de una línea sin moverla de sitio; con 0 la quita. */
export const setQuantity = (variantId: string, quantity: number) =>
  useShopCart.setState(({ lines }) => ({
    lines: lines.flatMap((line) => {
      if (line.variantId !== variantId) return [line];
      return quantity > 0 ? [{ ...line, quantity }] : [];
    }),
  }));

/** Añade una unidad. Si viene de un anuncio, la línea lo recuerda para la comisión (EMP-06). */
export const addToCart = (variantId: string, adId?: string) =>
  useShopCart.setState(({ lines }) => {
    const known = lines.find((line) => line.variantId === variantId);
    if (!known) return { lines: [...lines, { variantId, quantity: 1, ...(adId && { adId }) }] };
    const quantity = Math.min(known.quantity + 1, PURCHASE_QUANTITY_MAX);
    return {
      lines: lines.map((line) =>
        line === known ? { ...line, quantity, ...(adId && { adId }) } : line,
      ),
    };
  });

export const cartIsFull = (lines: PurchaseLine[], variantId: string) =>
  lines.length >= PURCHASE_LINES_MAX && !lines.some((line) => line.variantId === variantId);

export interface CartGroup {
  shop: Shop;
  lines: (CartItem & { quantity: number })[];
}

/**
 * El carrito con lo que dice el servidor ahora, por tiendas. Lo que ya no se vende se cae y la
 * cantidad no pasa de lo que queda. `changed`: hay algo distinto de lo que la persona dejó.
 */
export function priceShopCart(lines: PurchaseLine[], items: CartItem[]) {
  const known = new Map(items.map((item) => [item.variantId, item]));
  const groups = new Map<string, CartGroup>();
  const valid: PurchaseLine[] = [];
  for (const line of lines) {
    const item = known.get(line.variantId);
    const quantity = Math.min(line.quantity, item?.stock ?? 0);
    if (!item || !quantity) continue;
    valid.push({ ...line, quantity });
    const group = groups.get(item.shop.id) ?? { shop: item.shop, lines: [] };
    group.lines.push({ ...item, quantity });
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
    changed:
      valid.length !== lines.length ||
      valid.some((line, i) => line.quantity !== lines[i]!.quantity),
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
  };
}
