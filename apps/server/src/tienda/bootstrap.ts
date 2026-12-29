import { paysByCard } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  createTienda,
  TIENDA_MIGRATIONS,
  tiendaSchema,
  CardPayments,
  FakeCardProcessor,
  type CardProcessor,
  type Tienda,
  type TiendaDb,
  type TiendaPorts,
} from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { merchantPort } from '../http/ports';
import { StripeProcessor } from './stripe';
import { blobStore } from '../storage';

type Money = Pick<TiendaPorts, 'wallet' | 'cards'> & Pick<TiendaPorts['people'], 'canCollect'>;

/** El dinero de la Tienda por la Cartera, en la edición con Banco. */
export const walletMoney = (wallet: Wallet): Money => ({
  wallet: merchantPort(wallet, 'tienda'),
  canCollect: async (accountId) => !!(await wallet.accounts.find(accountId)),
});

/** Con tarjeta, en la edición sin Banco (D-297). */
export function cardMoney(db: TiendaDb, processor: CardProcessor, clock: { now(): Date }): Money {
  const cards = new CardPayments(db, processor, clock);
  return { wallet: cards, cards, canCollect: (accountId) => cards.canCollect(accountId) };
}

/** Lo que la Tienda ve del Núcleo: mover dinero, quién puede vender y quién ha bloqueado a quién. */
export const tiendaPorts = (identity: Identity, { canCollect, ...money }: Money): TiendaPorts => ({
  ...money,
  people: {
    canCollect,
    // El directorio solo da cuentas activas y sin medidas de moderación.
    sellers: async (accountIds) => {
      const profiles = await identity.directory.profiles(accountIds);
      return new Set(profiles.filter((one) => one.verified).map((one) => one.accountId));
    },
    active: (accountIds) => identity.directory.activeAmong(accountIds),
    fundsHeld: (accountIds) => identity.directory.fundsHeldAmong(accountIds),
    blockedIds: (accountId) => identity.blocks.blockedIds(accountId),
  },
});

/** La Tienda, si su base de datos está configurada. Cobra por la Cartera o, sin Banco, con tarjeta. */
export async function bootstrapTienda(
  config: AppConfig,
  identity?: Identity,
  wallet?: Wallet,
): Promise<{ tienda?: Tienda }> {
  const byCard = paysByCard(config.pillars);
  if (!config.tienda || !identity || !(byCard || wallet)) return {};
  await initCrypto();
  const { db } = await openDatabase(config.tienda.databaseUrl, tiendaSchema, TIENDA_MIGRATIONS);
  const clock = { now: () => new Date() };
  const processor = () =>
    config.stripe ? new StripeProcessor(config.stripe) : new FakeCardProcessor();
  const tienda = createTienda({
    db,
    ...tiendaPorts(identity, byCard ? cardMoney(db, processor(), clock) : walletMoney(wallet!)),
    blobs: blobStore(config),
    clock,
  });
  return { tienda };
}
