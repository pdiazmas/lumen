import { uuidv7 } from '@lumen/crypto';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { CardPayments } from '../cards';
import { FakeCardProcessor } from '../fake-cards';
import { createTestTienda } from '../testing';
import { ANA, BLAI, BUSINESS, DAY } from './harness';

const BACK = { path: '/tienda/carrito', app: true };
const HOUR = 3_600_000;

/** Una Tienda sin Banco: Ana vende una taza de 20 € y Blai compra. */
async function setup() {
  const processor = new FakeCardProcessor();
  const env = await createTestTienda((db, clock) => {
    const cards = new CardPayments(db, processor, clock);
    return {
      wallet: cards,
      cards,
      people: {
        sellers: async (ids) => new Set(ids),
        active: async (ids) => new Set(ids),
        fundsHeld: async () => new Set(),
        blockedIds: async () => [],
        canCollect: (id) => cards.canCollect(id),
      },
    };
  });
  const { tienda, clock } = env;
  const cards = tienda.cards!;
  const openShop = () =>
    tienda.seller.saveShop(ANA, {
      name: 'Barro y Sal',
      description: '',
      returnAddress: 'Carrer Forn 3, Lleida',
      shippingCents: 400,
      dispatchDays: 2,
      business: BUSINESS,
    });
  const stock = async (units: number) => {
    await cards.setUpPayouts(ANA, 'ana@lumen.example', BACK);
    await openShop();
    const image = await sharp({
      create: { width: 40, height: 40, channels: 3, background: '#888' },
    })
      .jpeg()
      .toBuffer();
    const { id: photoId } = await tienda.photos.upload(ANA, Readable.from([image]));
    await tienda.seller.saveProduct(ANA, uuidv7(), {
      name: 'Taza',
      description: '',
      category: 'hogar',
      priceCents: 2_000,
      photoIds: [photoId],
      variants: [{ name: '', stock: units }],
    });
    const panel = await tienda.seller.panel(ANA);
    return panel.products[0]!.variants[0]!.id;
  };
  const buy = (variantId: string, idempotencyKey: string) =>
    tienda.orders.purchase(
      BLAI,
      {
        lines: [{ variantId, quantity: 1 }],
        recipient: 'Blai',
        address: 'Carrer Nou 4, 25001 Lleida',
        expectedTotalCents: 2_400,
        idempotencyKey,
      },
      async () => new Map(),
    );
  const authorise = (idempotencyKey: string, amountCents = 2_400) =>
    cards.open(BLAI, { idempotencyKey, amountCents, back: BACK });
  return { ...env, clock, cards, processor, openShop, stock, buy, authorise };
}

describe('cobros con tarjeta sin Banco (D-297)', () => {
  let env: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    env = await setup();
  });
  afterEach(() => env.close());

  test('para vender faltan los datos de cobro, y basta con darlos una vez', async () => {
    const { tienda, cards, processor, openShop } = env;
    expect((await tienda.seller.panel(ANA)).needs).toBe('cuenta');
    await expect(openShop()).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    await cards.setUpPayouts(ANA, 'ana@lumen.example', BACK);
    // A medias en la página del proveedor, aún no.
    const [account] = processor.accounts.values();
    account!.ready = false;
    expect(await cards.canCollect(ANA)).toBe(false);
    account!.ready = true;
    await openShop();
    expect((await tienda.seller.panel(ANA)).needs).toBeNull();
    await cards.setUpPayouts(ANA, 'ana@lumen.example', BACK);
    expect(processor.accounts.size).toBe(1);
  });

  test('sin autorizar la tarjeta no hay pedido, y autorizada se cobra al comprar', async () => {
    const { stock, buy, authorise, tienda, processor } = env;
    const taza = await stock(3);
    const key = uuidv7();
    await expect(buy(taza, key)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    processor.outcome = 'abierta';
    const { url } = await authorise(key);
    expect((await authorise(key)).url).toBe(url);
    await expect(buy(taza, key)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    expect((await tienda.orders.list(BLAI)).orders).toEqual([]);

    const paid = uuidv7();
    processor.outcome = 'autorizada';
    await authorise(paid);
    // Volver de la página con todo hecho: solo falta comprar.
    expect((await authorise(paid)).url).toBeNull();
    const [order] = await buy(taza, paid);
    expect(await buy(taza, paid)).toMatchObject([{ id: order!.id }]);
    expect((await authorise(paid)).url).toBeNull();
    await expect(authorise(paid, 2_500)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('lo autorizado que no acaba en compra se suelta solo, sin cobrar', async () => {
    const { stock, buy, authorise, tienda, clock, processor } = env;
    const taza = await stock(3);
    const key = uuidv7();
    await authorise(key);
    await tienda.releaseCards();
    expect((await authorise(key)).url).toBeNull();
    clock.offsetMs += 2 * HOUR;
    await tienda.releaseCards();
    await expect(buy(taza, key)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    expect(processor.refunds.size).toBe(0);
    // Con la misma clave se puede volver a empezar.
    await authorise(key);
    expect(await buy(taza, key)).toHaveLength(1);
  });

  test('si se cobra y la respuesta se pierde, el repaso lo devuelve', async () => {
    const { stock, buy, authorise, tienda, clock, processor } = env;
    const taza = await stock(3);
    const key = uuidv7();
    await authorise(key);
    const { capture } = processor;
    processor.capture = async (ref) => {
      await capture.call(processor, ref);
      throw new Error('sin respuesta');
    };
    await expect(buy(taza, key)).rejects.toThrow('sin respuesta');
    clock.offsetMs += 2 * HOUR;
    await tienda.settle();
    await tienda.settle();
    await tienda.releaseCards();
    expect([...processor.refunds.values()]).toEqual([2_400]);
    expect((await tienda.orders.list(BLAI)).orders).toEqual([]);
  });

  test('cancelar devuelve a la tarjeta', async () => {
    const { stock, buy, authorise, tienda, processor } = env;
    const taza = await stock(3);
    const key = uuidv7();
    await authorise(key);
    const [order] = await buy(taza, key);
    await tienda.orders.cancel(BLAI, order!.id);
    expect([...processor.refunds]).toEqual([[order!.id, 2_400]]);
  });

  test('a quien vende se le ingresa pasado el plazo, y no si dejó de poder cobrar', async () => {
    const { stock, buy, authorise, tienda, clock, processor } = env;
    const taza = await stock(3);
    const key = uuidv7();
    await authorise(key);
    const [order] = await buy(taza, key);
    await tienda.seller.ship(ANA, order!.id, 'PK123');
    await tienda.orders.receive(BLAI, order!.id);
    await tienda.settle();
    expect(processor.transfers.size).toBe(0);
    clock.offsetMs += 20 * DAY;
    const [account] = processor.accounts.values();
    account!.ready = false;
    await tienda.settle();
    expect(processor.transfers.size).toBe(0);
    expect((await tienda.seller.panel(ANA)).needs).toBe('cuenta');
    account!.ready = true;
    await tienda.settle();
    await tienda.settle();
    // 20 € menos el 10 %, y el envío entero.
    expect([...processor.transfers.values()]).toMatchObject([{ amountCents: 2_200 }]);
    expect((await tienda.seller.panel(ANA)).collectedCents).toBe(2_200);
  });

  test('la copia de datos y la baja incluyen los pagos y la cuenta de cobro', async () => {
    const { stock, buy, authorise, tienda, cards } = env;
    const taza = await stock(3);
    const key = uuidv7();
    await authorise(key);
    await buy(taza, key);
    expect(await tienda.exportAccount(BLAI)).toMatchObject({
      card_payments: [{ amountCents: 2_400 }],
    });
    expect(await tienda.exportAccount(ANA)).toMatchObject({ seller_accounts: [{ ready: true }] });
    await tienda.purgeAccount(ANA);
    expect(await cards.canCollect(ANA)).toBe(false);
  });
});
