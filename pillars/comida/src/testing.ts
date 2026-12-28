/** Utilidades de prueba: Comida sobre PGlite en memoria con una cartera simulada. */
import { PGlite } from '@electric-sql/pglite';
import {
  LumenError,
  type MerchantCharge,
  type MerchantPayout,
  type MerchantRefund,
  type DishInput,
  type OwnedRestaurantInput,
} from '@lumen/contracts';
import { initCrypto, uuidv7 } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
  COMIDA_MIGRATIONS,
  createComida,
  type ComidaContext,
  type ComidaDb,
  type WalletPort,
} from './index';
import * as schema from './schema';

/** Quién vende, con un NIF inventado que pasa el control. */
export const FOOD_BUSINESS = {
  legalName: 'Casa Laia, SL',
  taxId: 'B12345674',
  email: 'hola@casalaia.example',
  healthRegistry: '26.001234/L',
};

/** Cartera en memoria: saldos, cobros idempotentes y devoluciones. */
export class FakeWallet implements WalletPort {
  readonly balances = new Map<string, number>();
  private readonly done = new Map<string, { id: string }>();
  /** Si se pone, la siguiente devolución falla una vez (cartera caída). */
  failNextRefund = false;
  /** El cobro se hace, pero quien lo pidió no llega a saberlo: como si el servidor se parase. */
  loseNextChargeReply = false;
  private readonly charges = new Map<string, { id: string; amountCents: number }>();

  balance(accountId: string) {
    return this.balances.get(accountId) ?? 0;
  }
  private once(accountId: string, key: string, deltaCents: number) {
    const repeated = this.done.get(`${accountId}:${key}`);
    if (repeated) return repeated;
    const balance = this.balance(accountId) + deltaCents;
    if (balance < 0) throw new LumenError('INSUFFICIENT_FUNDS');
    this.balances.set(accountId, balance);
    const movement = { id: uuidv7() };
    this.done.set(`${accountId}:${key}`, movement);
    return movement;
  }
  async charge(accountId: string, charge: MerchantCharge) {
    const movement = this.once(accountId, charge.idempotencyKey, -charge.amountCents);
    this.charges.set(`${accountId}:${charge.idempotencyKey}`, {
      id: movement.id,
      amountCents: charge.amountCents,
    });
    if (this.loseNextChargeReply) {
      this.loseNextChargeReply = false;
      throw new LumenError('INTERNAL');
    }
    return movement;
  }
  async findCharge(accountId: string, idempotencyKey: string) {
    return this.charges.get(`${accountId}:${idempotencyKey}`) ?? null;
  }
  /** Sin cuenta de Banco no se puede ingresar: se da de alta poniéndole saldo. */
  async payout(accountId: string, payout: MerchantPayout) {
    if (!this.balances.has(accountId)) throw new LumenError('NOT_FOUND');
    return this.once(accountId, payout.idempotencyKey, payout.amountCents);
  }
  async refund(accountId: string, refund: MerchantRefund) {
    if (this.failNextRefund) {
      this.failNextRefund = false;
      throw new LumenError('INTERNAL');
    }
    return this.once(accountId, refund.idempotencyKey, refund.amountCents);
  }
}

/**
 * La base ya migrada, una vez por archivo de pruebas: cada prueba parte de una copia, que tarda la
 * quinta parte que crearla y migrarla de nuevo.
 */
let migrated: Promise<Blob | File> | undefined;
async function migratedData() {
  const client = new PGlite();
  await migrate(drizzle({ client, schema }), { migrationsFolder: COMIDA_MIGRATIONS });
  const data = await client.dumpDataDir('none');
  await client.close();
  return data;
}

/** Comida sobre PGlite con la cartera que se le pase (la real en las pruebas del servidor). */
export async function createTestComida(
  wallet: WalletPort,
  /** Lo que la identidad sabe de cada cuenta: sin decir nada, todas activas y con permiso. */
  people: Partial<Omit<ComidaContext, 'db' | 'wallet' | 'clock'>> = {},
) {
  await initCrypto();
  const client = new PGlite({ loadDataDir: await (migrated ??= migratedData()) });
  const db = drizzle({ client, schema });
  // Mediodía en la hora local de los restaurantes: todos los de prueba están abiertos.
  const clock = {
    base: new Date('2026-12-21T13:00:00+01:00').getTime(),
    offsetMs: 0,
    now: () => new Date(clock.base + clock.offsetMs),
  };
  const comida = createComida({
    db: db as unknown as ComidaDb,
    wallet,
    activeAmong: async (ids) => new Set(ids),
    closedAmong: async () => new Set(),
    fundsHeldAmong: async () => new Set(),
    isVerified: async () => true,
    isBlockedBetween: async () => false,
    mayUseOrders: async () => true,
    ...people,
    clock,
  });
  await comida.seedDemo();
  return { comida, clock, client, close: () => client.close() };
}

export async function setupComida() {
  const wallet = new FakeWallet();
  /** Cuentas con una medida de moderación. */
  const inactive = new Set<string>();
  /** Cuentas cerradas por moderación y, de ellas, las cerradas por estafa. */
  const closed = new Set<string>();
  const held = new Set<string>();
  /** Cuentas sin la identidad verificada. */
  const unverified = new Set<string>();
  /** Cuentas que no dejan usar sus pedidos para recomendarles. */
  const discreet = new Set<string>();
  /** Quién ha bloqueado a quién. */
  const blocks: [string, string][] = [];
  const env = await createTestComida(wallet, {
    activeAmong: async (ids) => new Set(ids.filter((id) => !inactive.has(id))),
    closedAmong: async (ids) => new Set(ids.filter((id) => closed.has(id))),
    fundsHeldAmong: async (ids) => new Set(ids.filter((id) => held.has(id))),
    isVerified: async (id) => !unverified.has(id),
    isBlockedBetween: async (a, b) => blocks.some((pair) => pair.includes(a) && pair.includes(b)),
    mayUseOrders: async (id) => !discreet.has(id),
  });
  return { ...env, wallet, inactive, closed, held, unverified, discreet, blocks };
}

/** Casa Laia, abierta todo el día, con un fricandó a la venta. */
export async function setupVenue(
  ownerId: string,
  { deliveryFeeCents, priceCents }: { deliveryFeeCents: number; priceCents: number },
) {
  const env = await setupComida();
  const house: OwnedRestaurantInput = {
    name: 'Casa Laia',
    cuisine: 'catalana',
    priceLevel: 2,
    description: '',
    address: 'Carrer de Baix 3',
    prepMinutes: 20,
    delivery: true,
    pickup: true,
    deliveryFeeCents,
    opensAt: '00:00',
    closesAt: '00:00',
    seats: 60,
  };
  const stew: DishInput = {
    section: 'Platos',
    name: 'Fricandó',
    description: '',
    priceCents,
    allergens: [],
    traces: [],
    diets: [],
  };
  const { id: venueId } = await env.comida.owners.create(ownerId, house);
  const { id: stewId } = await env.comida.owners.addDish(ownerId, venueId, stew);
  return { ...env, house, stew, venueId, stewId };
}
