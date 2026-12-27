import {
  LumenError,
  type ProductInput,
  type PurchaseCreate,
  type PurchaseLine,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import type { TiendaWallet } from '../context';
import { createTestTienda } from '../testing';

export const DAY = 86_400_000;
export const ANA = '01900000-0000-7000-8000-00000000000a';
export const BLAI = '01900000-0000-7000-8000-00000000000b';
export const CARLA = '01900000-0000-7000-8000-00000000000c';
export const DANI = '01900000-0000-7000-8000-00000000000d';
const START_CENTS = 100_000;

/** Apuntes por cuenta y clave: repetir una clave no mueve dinero otra vez, como en la Cartera. */
class LedgerDouble implements TiendaWallet {
  private readonly entries = new Map<string, { id: string; cents: number }>();
  /** La siguiente operación de este tipo se hace pero su respuesta se pierde, o no llega a hacerse. */
  fault: { on: 'charge' | 'refund' | 'payout'; lost: boolean } | null = null;

  balance(accountId: string) {
    return [...this.entries]
      .filter(([key]) => key.startsWith(accountId))
      .reduce((sum, [, entry]) => sum + entry.cents, START_CENTS);
  }

  private async post(on: 'charge' | 'refund' | 'payout', key: string, cents: number) {
    const fault = this.fault?.on === on ? this.fault : null;
    if (fault) this.fault = null;
    if (fault && !fault.lost) throw new LumenError('INTERNAL');
    const entry = this.entries.get(key) ?? { id: uuidv7(), cents };
    this.entries.set(key, entry);
    if (fault) throw new LumenError('INTERNAL');
    return { id: entry.id };
  }

  charge: TiendaWallet['charge'] = async (who, { amountCents, idempotencyKey }) => {
    if (this.balance(who) < amountCents) throw new LumenError('INSUFFICIENT_FUNDS');
    return this.post('charge', `${who}:${idempotencyKey}`, -amountCents);
  };
  refund: TiendaWallet['refund'] = (who, { amountCents, idempotencyKey }) =>
    this.post('refund', `${who}:${idempotencyKey}`, amountCents);
  payout: TiendaWallet['payout'] = (who, { amountCents, idempotencyKey }) =>
    this.post('payout', `${who}:${idempotencyKey}`, amountCents);
  findCharge: TiendaWallet['findCharge'] = async (who, key) => {
    const entry = this.entries.get(`${who}:${key}`);
    return entry ? { id: entry.id, amountCents: -entry.cents } : null;
  };
}

/** Una Tienda limpia por prueba, con dos personas que venden (Ana y Blai) y dos que compran. */
export async function setupTienda() {
  const wallet = new LedgerDouble();
  /** Cuentas congeladas o con una medida de moderación. */
  const inactive = new Set<string>();
  const { tienda, clock, close } = await createTestTienda({
    wallet,
    isVerified: async (id) => id !== DANI,
    activeAmong: async (ids) => new Set(ids.filter((id) => !inactive.has(id))),
  });
  const image = await sharp({
    create: { width: 40, height: 40, channels: 3, background: '#888' },
  })
    .jpeg()
    .toBuffer();

  const openShop = (owner: string, name: string, shippingCents = 0) =>
    tienda.seller.saveShop(owner, { name, description: '', shippingCents, dispatchDays: 2 });
  const photo = async (owner: string) =>
    (await tienda.photos.upload(owner, Readable.from([image]))).id;
  /** Pone un producto a la venta y devuelve su ficha. */
  const sell = async (owner: string, input: Partial<ProductInput> = {}) => {
    const id = await tienda.seller.saveProduct(owner, {
      name: 'Taza de barro',
      description: 'Hecha a mano',
      category: 'hogar',
      priceCents: 2_000,
      photoIds: [await photo(owner)],
      variants: [{ name: '', stock: 5 }],
      ...input,
    });
    return tienda.catalog.get(CARLA, id);
  };
  const order = (lines: PurchaseLine[], expectedTotalCents: number): PurchaseCreate => ({
    lines,
    recipient: 'Carla Puig',
    address: 'Carrer Major 1, 08001 Barcelona',
    expectedTotalCents,
    idempotencyKey: uuidv7(),
  });
  const buy = (input: PurchaseCreate, buyer = CARLA, ads = new Map<string, string>()) =>
    tienda.orders.purchase(buyer, input, ads);
  const later = (ms: number) => {
    clock.offsetMs += ms;
  };
  return { tienda, close, wallet, inactive, openShop, photo, sell, order, buy, later };
}

export type TiendaEnv = Awaited<ReturnType<typeof setupTienda>>;
