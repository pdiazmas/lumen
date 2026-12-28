import {
  dayStart,
  LumenError,
  workDay,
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

  /** Lo que ha entrado y no ha salido: lo retenido de los pedidos y las comisiones de LUMEN. */
  get kept() {
    return -[...this.entries.values()].reduce((sum, { cents }) => sum + cents, 0);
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

/** Quién vende, con un NIF inventado que pasa el control. */
export const BUSINESS = {
  legalName: 'Barro y Sal, SL',
  taxId: 'B12345674',
  email: 'hola@barroysal.example',
};
/** Lo que se cuenta al reclamar o al pedir una devolución, con sus fotos si las hay. */
export const said = (text: string, photoIds: string[] = []) => ({ text, photoIds });

/** Una Tienda limpia por prueba, con dos personas que venden (Ana y Blai) y dos que compran. */
export async function setupTienda() {
  const wallet = new LedgerDouble();
  /** Cuentas con una medida, cerradas por estafa, sin cuenta de Banco y bloqueos de cada persona. */
  const people = {
    banned: new Set<string>(),
    held: new Set<string>(),
    noAccount: new Set<string>(),
    blocks: new Map<string, string[]>(),
  };
  const { tienda, clock, close } = await createTestTienda({
    wallet,
    people: {
      sellers: async (ids) => new Set(ids.filter((id) => id !== DANI && !people.banned.has(id))),
      active: async (ids) => new Set(ids.filter((id) => !people.banned.has(id))),
      fundsHeld: async (ids) => new Set(ids.filter((id) => people.held.has(id))),
      blockedIds: async (id) => people.blocks.get(id) ?? [],
      canCollect: async (id) => !people.noAccount.has(id),
    },
  });
  const today = clock.now();
  /** Pone el reloj a esa hora de Madrid, tantos días después de empezar: los plazos son días enteros. */
  const at = (days: number, hour: number) => {
    const moment = dayStart(workDay(today, days)).getTime() + hour * 3_600_000;
    clock.offsetMs = moment - Date.now();
  };
  at(0, 9);
  const image = await sharp({
    create: { width: 40, height: 40, channels: 3, background: '#888' },
  })
    .jpeg()
    .toBuffer();

  const openShop = (owner: string, name: string, shippingCents = 0) =>
    tienda.seller.saveShop(owner, {
      name,
      description: '',
      returnAddress: 'Carrer Forn 3, Lleida',
      shippingCents,
      dispatchDays: 2,
      business: BUSINESS,
    });
  const photo = async (owner: string) =>
    (await tienda.photos.upload(owner, Readable.from([image]))).id;
  /** Pone un producto a la venta y devuelve su ficha. */
  const sell = async (owner: string, input: Partial<ProductInput> = {}) => {
    const id = uuidv7();
    await tienda.seller.saveProduct(owner, id, {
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
    tienda.orders.purchase(buyer, input, async () => ads);
  const later = (ms: number) => {
    clock.offsetMs += ms;
  };
  return { tienda, clock, close, wallet, people, openShop, photo, sell, order, buy, later, at };
}

export type TiendaEnv = Awaited<ReturnType<typeof setupTienda>>;
