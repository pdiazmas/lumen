import { uuidv7 } from '@lumen/crypto';
import { ANA, BLAI, CARLA, DANI, DAY, setupTienda, type TiendaEnv } from './harness';

let env: TiendaEnv;
beforeEach(async () => {
  env = await setupTienda();
  await env.openShop(ANA, 'Barro y Sal', 400);
});
afterEach(() => env.close());

const START = 100_000;
const line = (product: { variants: { id: string }[] }, quantity = 1, adId?: string) => ({
  variantId: product.variants[0]!.id,
  quantity,
  ...(adId && { adId }),
});
const stock = async (id: string) =>
  (await env.tienda.catalog.get(CARLA, id)).variants.map((variant) => variant.stock);
/** Una taza comprada: 20 € más 4 € de envío. */
const bought = async () => {
  const product = await env.sell(ANA);
  const [order] = await env.buy(env.order([line(product)], 2_400));
  return { product, order: order! };
};
const status = async (id: string) => (await env.tienda.orders.get(CARLA, id)).status;
const sale = async () => (await env.tienda.seller.panel(ANA)).orders[0]!;

describe('Comprar', () => {
  test('se paga una vez y sale un pedido por tienda, con sus envíos', async () => {
    await env.openShop(BLAI, 'Moda Nord', 300);
    const cup = await env.sell(ANA);
    const shirt = await env.sell(BLAI, { name: 'Camiseta', priceCents: 1_000 });
    const input = env.order([line(cup, 2), line(shirt)], 5_700);
    const orders = await env.buy(input);
    expect(orders.map((o) => [o.shopName, o.totalCents, o.status]).sort()).toEqual([
      ['Barro y Sal', 4_400, 'preparando'],
      ['Moda Nord', 1_300, 'preparando'],
    ]);
    expect(env.wallet.balance(CARLA)).toBe(START - 5_700);
    expect(await stock(cup.id)).toEqual([3]);
    // Repetir la misma compra no cobra ni pide otra vez.
    expect((await env.buy(input)).map((o) => o.id).sort()).toEqual(orders.map((o) => o.id).sort());
    expect(env.wallet.balance(CARLA)).toBe(START - 5_700);
    expect(await env.tienda.orders.heldCents()).toBe(5_700);
    expect(await env.tienda.orders.list(CARLA)).toHaveLength(2);
    expect(await env.tienda.orders.list(DANI)).toEqual([]);
  });

  test('no se compra con otro precio, sin existencias, lo propio ni lo ajeno a la venta', async () => {
    const cup = await env.sell(ANA);
    const cases = [
      [env.order([line(cup)], 2_399), CARLA, 'CONFLICT'],
      [env.order([line(cup, 6)], 12_400), CARLA, 'CONFLICT'],
      [env.order([{ variantId: uuidv7(), quantity: 1 }], 2_400), CARLA, 'CONFLICT'],
      [env.order([line(cup)], 2_400), ANA, 'FORBIDDEN'],
    ] as const;
    for (const [input, buyer, code] of cases) {
      await expect(env.buy(input, buyer)).rejects.toMatchObject({ code });
    }
    expect(env.wallet.balance(CARLA)).toBe(START);
  });

  test('dos personas a por la última unidad: una la compra y la otra recupera su dinero', async () => {
    const cup = await env.sell(ANA, { variants: [{ name: '', stock: 1 }] });
    const results = await Promise.allSettled([
      env.buy(env.order([line(cup)], 2_400)),
      env.buy(env.order([line(cup)], 2_400), DANI),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect([env.wallet.balance(CARLA), env.wallet.balance(DANI)].sort()).toEqual(
      [START, START - 2_400].sort(),
    );
    expect(await stock(cup.id)).toEqual([0]);
  });

  /** La Cartera cobra, pero la respuesta se pierde. */
  const halfPaid = async () => {
    const cup = await env.sell(ANA);
    const input = env.order([line(cup)], 2_400);
    env.wallet.fault = { on: 'charge', lost: true };
    await expect(env.buy(input)).rejects.toMatchObject({ code: 'INTERNAL' });
    return { cup, input };
  };

  test('un cobro que se queda a medias se devuelve solo y esa compra ya no sirve', async () => {
    const { cup, input } = await halfPaid();
    expect(env.wallet.balance(CARLA)).toBe(START - 2_400);
    // Todavía no se sabe si llegará: decir que no hay compra haría pagar otra (R10A-04).
    const placed = () => env.tienda.orders.placedWith(CARLA, input.idempotencyKey);
    await expect(placed()).rejects.toMatchObject({ code: 'CONFLICT' });
    await env.tienda.settle();
    // Aún puede estar terminándose: no se toca.
    expect(env.wallet.balance(CARLA)).toBe(START - 2_400);
    env.later(11 * 60_000);
    await env.tienda.settle();
    expect(env.wallet.balance(CARLA)).toBe(START);
    expect(await env.tienda.orders.heldCents()).toBe(0);
    await expect(env.buy(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await stock(cup.id)).toEqual([5]);
  });

  test('reintentar un cobro a medias acaba la compra sin cobrar dos veces', async () => {
    const { input } = await halfPaid();
    expect(await env.buy(input)).toHaveLength(1);
    expect(env.wallet.balance(CARLA)).toBe(START - 2_400);
  });
});

describe('Pedidos', () => {
  test('un cobro rechazado no deja nada a medias: esa persona puede darse de baja', async () => {
    const lamp = await env.sell(ANA, { priceCents: START * 2 });
    const line = { variantId: lamp.variants[0]!.id, quantity: 1 };
    await expect(env.buy(env.order([line], START * 2 + 400))).rejects.toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
    });
    await expect(env.tienda.assertSettled(CARLA)).resolves.toBeUndefined();
  });

  test('cancelar antes de que salga devuelve el dinero y las existencias', async () => {
    const { product, order } = await bought();
    await expect(env.tienda.orders.cancel(DANI, order.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const cancelled = await env.tienda.orders.cancel(CARLA, order.id);
    expect(cancelled).toMatchObject({ status: 'cancelado', refundedCents: 2_400 });
    expect(env.wallet.balance(CARLA)).toBe(START);
    expect(await stock(product.id)).toEqual([5]);
    expect((await env.tienda.catalog.get(CARLA, product.id)).sold).toBe(0);
    await expect(env.tienda.orders.cancel(CARLA, order.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('una devolución que falla la acaba el repaso, una sola vez', async () => {
    const { order } = await bought();
    env.wallet.fault = { on: 'refund', lost: true };
    expect(await env.tienda.orders.cancel(CARLA, order.id)).toMatchObject({ refundedCents: 0 });
    await env.tienda.settle();
    expect(await env.tienda.orders.get(CARLA, order.id)).toMatchObject({ refundedCents: 2_400 });
    expect(env.wallet.balance(CARLA)).toBe(START);
  });

  test('enviado y recibido, la tienda cobra al acabar el plazo de devolución, sin la comisión', async () => {
    const { order } = await bought();
    await expect(env.tienda.seller.ship(BLAI, order.id, '')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await env.tienda.seller.ship(ANA, order.id, 'ES123');
    await expect(env.tienda.orders.cancel(CARLA, order.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await env.tienda.orders.receive(CARLA, order.id)).toMatchObject({
      status: 'entregado',
      tracking: 'ES123',
    });
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBe(START);
    // Entregado: la tienda ya no necesita saber dónde vive.
    expect(await sale()).toMatchObject({
      address: '',
      recipient: '',
      netCents: 2_200,
      paid: false,
    });
    env.later(15 * DAY);
    env.wallet.fault = { on: 'payout', lost: false };
    await expect(env.tienda.settle()).rejects.toThrow('Han fallado 1 de');
    await env.tienda.settle();
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBe(START + 2_200);
    expect(await env.tienda.seller.panel(ANA)).toMatchObject({
      toCollectCents: 0,
      collectedCents: 2_200,
    });
    await expect(env.tienda.orders.askReturn(CARLA, order.id, '')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('con una medida de moderación en la vendedora, lo vendido se le ingresa igual', async () => {
    const { order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, 'ES123');
    await env.tienda.orders.receive(CARLA, order.id);
    env.later(15 * DAY);
    env.inactive.add(ANA);
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBe(START + 2_200);
  });

  test('una venta de un anuncio lleva comisión aparte, solo en su producto', async () => {
    const cup = await env.sell(ANA);
    const plate = await env.sell(ANA, { name: 'Plato', priceCents: 1_000 });
    const [ad, foreign] = [uuidv7(), uuidv7()];
    const ads = new Map([
      [ad, cup.id],
      [foreign, cup.id],
    ]);
    await env.buy(env.order([line(cup, 1, ad), line(plate, 1, foreign)], 3_400), CARLA, ads);
    // 10 % de 30 € más 5 % de los 20 € de la taza; el envío va entero a la tienda.
    expect(await sale()).toMatchObject({ adCommissionCents: 100, netCents: 3_400 - 300 - 100 });
  });

  test('se devuelve en 14 días y el dinero vuelve cuando la tienda lo recibe', async () => {
    const { order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, '');
    // Nadie confirma: se da por entregado a los 10 días.
    env.later(11 * DAY);
    expect(await status(order.id)).toBe('entregado');
    expect(await env.tienda.orders.askReturn(CARLA, order.id, 'Llegó rota')).toMatchObject({
      status: 'devolucion',
      returnUntil: null,
    });
    expect(await sale()).toMatchObject({ returnText: 'Llegó rota', status: 'devolucion' });
    env.later(20 * DAY);
    expect(await status(order.id)).toBe('devolucion');
    await env.tienda.seller.acceptReturn(ANA, order.id);
    expect(await status(order.id)).toBe('devuelto');
    expect([env.wallet.balance(CARLA), env.wallet.balance(ANA)]).toEqual([START, START]);
    env.later(60 * DAY);
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBe(START);
  });

  test('si la tienda no hace nada, el pedido se cancela y la devolución se da por buena', async () => {
    const { product, order } = await bought();
    const [second] = await env.buy(env.order([line(product)], 2_400));
    await env.tienda.seller.ship(ANA, second!.id, '');
    await env.tienda.orders.receive(CARLA, second!.id);
    await env.tienda.orders.askReturn(CARLA, second!.id, '');
    env.later(8 * DAY);
    await env.tienda.settle();
    expect([await status(order.id), await status(second!.id)]).toEqual(['cancelado', 'devolucion']);
    env.later(7 * DAY);
    await env.tienda.settle();
    expect(await status(second!.id)).toBe('devuelto');
    expect(env.wallet.balance(CARLA)).toBe(START);
  });

  test('avisa a cada parte de lo que le toca', async () => {
    const { order } = await bought();
    const kinds = async (accountId: string) =>
      (await env.tienda.center.notices!({ accountId } as never)).map((notice) => notice.kind);
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([['tienda.order'], []]);
    await env.tienda.seller.ship(ANA, order.id, '');
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([[], ['tienda.shipped']]);
    await env.tienda.orders.receive(CARLA, order.id);
    await env.tienda.orders.askReturn(CARLA, order.id, '');
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([['tienda.return'], []]);
  });
});

describe('Opiniones y datos', () => {
  test('solo opina quien lo ha recibido, una vez, y sin su nombre', async () => {
    const { product, order } = await bought();
    const review = (stars: number) =>
      env.tienda.reviews.save(CARLA, product.id, { stars, text: 'Bonita' });
    await expect(review(5)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await env.tienda.seller.ship(ANA, order.id, '');
    await env.tienda.orders.receive(CARLA, order.id);
    await review(3);
    await review(5);
    const seen = await env.tienda.reviews.list(DANI, product.id);
    expect(seen).toMatchObject({ canReview: false, reviews: [{ stars: 5, mine: false }] });
    expect(JSON.stringify(seen)).not.toContain(CARLA);
    expect((await env.tienda.catalog.get(CARLA, product.id)).rating).toEqual({
      average: 5,
      count: 1,
    });
    // Retirada por moderación no la ve nadie, no cuenta y no se puede poner otra (MED-07).
    const { moderation, reviews, catalog } = env.tienda;
    const { id } = seen.reviews[0]!;
    await moderation.remove('resena', id);
    expect(await reviews.list(CARLA, product.id)).toEqual({ canReview: false, reviews: [] });
    expect((await catalog.get(CARLA, product.id)).rating).toBeNull();
    await expect(review(1)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await moderation.restore('resena', id);
    expect(await reviews.list(DANI, product.id)).toEqual(seen);
    // La de una cuenta con una medida tampoco se ve, y vuelve al levantarla.
    env.inactive.add(CARLA);
    expect((await reviews.list(DANI, product.id)).reviews).toEqual([]);
    env.inactive.delete(CARLA);
    expect(
      await moderation.ownerOf('cuenta', (await catalog.get(DANI, product.id)).shop.id),
    ).toEqual({ accountId: ANA });
  });

  test('con dinero pendiente no se puede dar de baja ni quien compra ni quien vende (EST-45)', async () => {
    const { order } = await bought();
    const settled = (who: string) => env.tienda.assertSettled(who);
    const open = { code: 'ORDERS_OPEN' };
    await expect(settled(CARLA)).rejects.toMatchObject(open);
    await expect(settled(ANA)).rejects.toMatchObject(open);
    await expect(settled(DANI)).resolves.toBeUndefined();
    await env.tienda.seller.ship(ANA, order.id, '');
    await env.tienda.orders.receive(CARLA, order.id);
    // Ya lo tiene: puede irse. A quien vende aún le falta cobrar.
    await expect(settled(CARLA)).resolves.toBeUndefined();
    await expect(settled(ANA)).rejects.toMatchObject(open);
    env.later(15 * 86_400_000);
    await env.tienda.settle();
    await expect(settled(ANA)).resolves.toBeUndefined();
  });

  test('la copia lleva lo propio y la baja borra los datos y devuelve lo que no salió', async () => {
    const { product, order } = await bought();
    await env.tienda.catalog.setSaved(CARLA, product.id, true);
    expect(await env.tienda.exportAccount(CARLA)).toMatchObject({
      orders: [{ id: order.id }],
      saved: [product.id],
      shop: null,
    });
    expect(JSON.stringify(await env.tienda.exportAccount(ANA))).not.toContain('Carrer Major');
    expect(await env.tienda.exportAccount(DANI)).toBeNull();
    await env.tienda.purgeAccount(CARLA);
    expect(env.wallet.balance(CARLA)).toBe(START);
    expect(await sale()).toMatchObject({ status: 'cancelado', address: '' });
    await env.tienda.purgeAccount(ANA);
    await expect(env.tienda.catalog.get(DANI, product.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await env.tienda.seller.panel(ANA)).shop).toBeNull();
  });
});
