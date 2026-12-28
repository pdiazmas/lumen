import { uuidv7 } from '@lumen/crypto';
import { purchases, shops } from '../schema';
import { promisedDay } from '../status';
import {
  ANA,
  BLAI,
  BUSINESS,
  CARLA,
  DANI,
  DAY,
  said,
  setupTienda,
  type TiendaEnv,
} from './harness';

let env: TiendaEnv;
beforeEach(async () => {
  env = await setupTienda();
  await env.openShop(ANA, 'Barro y Sal', 400);
});
afterEach(() => env.close());

const START = 100_000;
const line = (product: { variants: { id: string }[] }, quantity = 1) => ({
  variantId: product.variants[0]!.id,
  quantity,
});
const stock = async (id: string) =>
  (await env.tienda.catalog.get(CARLA, id)).variants.map((variant) => variant.stock);
/** Una taza comprada: 20 € más 4 € de envío. */
const bought = async () => {
  const product = await env.sell(ANA);
  const [order] = await env.buy(env.order([line(product)], 2_400));
  return { product, order: order! };
};
const told = (accountId: string) => env.tienda.center.notices!({ accountId } as never);
const status = async (id: string) => (await env.tienda.orders.get(CARLA, id)).status;
const sale = async () => (await env.tienda.seller.panel(ANA)).orders[0]!;

/** La Cartera cobra, pero la respuesta se pierde. */
const halfPaid = async () => {
  const cup = await env.sell(ANA);
  const input = env.order([line(cup)], 2_400);
  env.wallet.fault = { on: 'charge', lost: true };
  await expect(env.buy(input)).rejects.toMatchObject({ code: 'INTERNAL' });
  return { cup, input };
};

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
    expect((await env.tienda.orders.list(CARLA)).orders).toHaveLength(2);
    expect(await env.tienda.orders.list(DANI)).toEqual({ orders: [], nextPage: null });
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
    const asked = (who: string) => env.tienda.orders.placedWith(who, input.idempotencyKey);
    // Mientras se cobra aún no se sabe.
    await expect(asked(CARLA)).rejects.toMatchObject({ code: 'CONFLICT' });
    const [order] = await env.buy(input);
    expect(env.wallet.balance(CARLA)).toBe(START - 2_400);
    // Si la respuesta se pierde, se puede preguntar qué pasó; solo quien compró.
    expect(await asked(CARLA)).toEqual([order!.id]);
    expect(await asked(DANI)).toEqual([]);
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
    // Si la respuesta se perdió, repetirlo dice lo mismo y no devuelve dos veces.
    expect(await env.tienda.orders.cancel(CARLA, order.id)).toEqual(cancelled);
    expect(env.wallet.balance(CARLA)).toBe(START);
    await expect(env.tienda.seller.ship(ANA, order.id, '')).rejects.toMatchObject({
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
    await expect(env.tienda.orders.askReturn(CARLA, order.id, said(''))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('con una medida de moderación en la vendedora, lo vendido se le ingresa igual', async () => {
    const { order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, 'ES123');
    await env.tienda.orders.receive(CARLA, order.id);
    env.later(15 * DAY);
    env.people.banned.add(ANA);
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBe(START + 2_200);
  });

  test('una venta de un anuncio lleva comisión aparte, solo en su producto', async () => {
    const cup = await env.sell(ANA);
    const plate = await env.sell(ANA, { name: 'Plato', priceCents: 1_000 });
    const adId = uuidv7();
    const input = env.order([line(cup), line(plate)], 3_400);
    const [order] = await env.buy(input, CARLA, new Map([[cup.id, adId]]));
    // 10 % de 30 € más 5 % de los 20 € de la taza; el envío va entero a la tienda.
    expect(await sale()).toMatchObject({ adCommissionCents: 100, netCents: 3_400 - 300 - 100 });
    expect(await env.tienda.orders.salesOfAds([adId])).toEqual(
      new Map([[adId, { sales: 1, salesCents: 2_000, commissionCents: 100 }]]),
    );
    await env.tienda.orders.cancel(CARLA, order!.id);
    expect((await env.tienda.orders.salesOfAds([adId])).size).toBe(0);
    expect(await sale()).toMatchObject({ netCents: 0, cancelledBy: 'comprador' });
  });

  test('se devuelve en 14 días y el dinero vuelve cuando la tienda lo recibe', async () => {
    const { order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, '');
    // Nadie confirma: se da por entregado a los 10 días.
    env.later(11 * DAY);
    expect(await status(order.id)).toBe('entregado');
    expect(await env.tienda.orders.askReturn(CARLA, order.id, said('Llegó rota'))).toMatchObject({
      status: 'devolucion',
      returnUntil: null,
    });
    expect(await sale()).toMatchObject({ returnText: 'Llegó rota', status: 'devolucion' });
    const sent = await env.tienda.orders.sendReturn(CARLA, order.id, 'VUELTA1');
    expect(sent).toMatchObject({
      returnTracking: 'VUELTA1',
      returnAddress: 'Carrer Forn 3, Lleida',
    });
    await expect(env.tienda.orders.keep(CARLA, order.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await env.tienda.seller.refund(ANA, order.id);
    await env.tienda.seller.refund(ANA, order.id);
    expect(await env.tienda.orders.get(CARLA, order.id)).toMatchObject({
      status: 'devuelto',
      returnAddress: '',
    });
    expect([env.wallet.balance(CARLA), env.wallet.balance(ANA)]).toEqual([START, START]);
    env.later(60 * DAY);
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBe(START);
  });

  /** Una taza comprada y enviada. */
  const shipped = async () => {
    const { product, order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, 'ES1');
    return { product, id: order.id };
  };
  const returning = async () => {
    const { id } = await shipped();
    await env.tienda.orders.receive(CARLA, id);
    await env.tienda.orders.askReturn(CARLA, id, said(''));
    return id;
  };
  const balances = () => [env.wallet.balance(CARLA), env.wallet.balance(ANA)];

  test('si la tienda no envía, el pedido se cancela solo', async () => {
    const { order } = await bought();
    env.later(8 * DAY);
    await env.tienda.settle();
    expect(await env.tienda.orders.get(CARLA, order.id)).toMatchObject({
      status: 'cancelado',
      cancelledBy: 'plazo',
    });
    expect(balances()).toEqual([START, START]);
  });

  test('una devolución mandada y sin contestar se da por buena', async () => {
    const id = await returning();
    await env.tienda.orders.sendReturn(CARLA, id, '');
    env.later(13 * DAY);
    await env.tienda.settle();
    expect(await status(id)).toBe('devolucion');
    env.later(2 * DAY);
    await env.tienda.settle();
    expect(await status(id)).toBe('devuelto');
    expect(balances()).toEqual([START, START]);
  });

  test('pedir la devolución y no mandar nada no devuelve el dinero', async () => {
    const id = await returning();
    env.later(15 * DAY);
    expect(await env.tienda.orders.get(CARLA, id)).toMatchObject({
      status: 'entregado',
      returnUntil: null,
      canClaim: false,
    });
    await env.tienda.settle();
    // Espera unos días por si sí lo había mandado y no lo dijo (R4A-02).
    expect(balances()).toEqual([START - 2_400, START]);
    env.later(8 * DAY);
    await env.tienda.settle();
    expect(balances()).toEqual([START - 2_400, START + 2_200]);
    await expect(env.tienda.orders.review(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Al borrarse la dirección sigue cerrada (R4A-01).
    env.later(91 * DAY);
    await env.tienda.settle();
    expect(await env.tienda.orders.get(CARLA, id)).toMatchObject({
      ...{ status: 'entregado', returnLapsed: true, deadline: null },
    });
  });

  test('la baja de quien no mandó la devolución no deja a la tienda sin su dinero (R5A-01)', async () => {
    await returning();
    env.later(15 * DAY);
    await env.tienda.purgeAccount(CARLA);
    env.later(8 * DAY);
    await env.tienda.settle();
    expect(balances()).toEqual([START - 2_400, START + 2_200]);
  });

  test('una devolución mandada sin decirlo se pasa a revisión antes de ingresar', async () => {
    const id = await returning();
    env.later(16 * DAY);
    // Cambiar la dirección no abre la que ya caducó.
    await env.tienda.seller.saveReturnAddress(ANA, 'Carrer Nou 9, Lleida');
    expect(await env.tienda.orders.byId(id)).toMatchObject([{ canReview: true }]);
    await env.tienda.orders.review(id);
    env.later(30 * DAY);
    await env.tienda.settle();
    expect(await status(id)).toBe('devolucion');
    expect((await env.tienda.orders.disputeStats()).pending).toBe(1);
    await env.tienda.orders.decide(id, { refund: true, answer: 'El seguimiento lo prueba' });
    expect(balances()).toEqual([START, START]);
  });

  test('el último día de un plazo vale hasta que acaba (R4B-01)', async () => {
    const { order } = await bought();
    env.at(7, 20);
    await env.tienda.settle();
    expect(await status(order.id)).toBe('preparando');
    await env.tienda.seller.ship(ANA, order.id, '');
    await env.tienda.orders.receive(CARLA, order.id);
    env.at(21, 23);
    await env.tienda.orders.askReturn(CARLA, order.id, said(''));
    env.at(35, 23);
    await env.tienda.settle();
    expect(await status(order.id)).toBe('devolucion');
    env.at(36, 0);
    expect(await status(order.id)).toBe('entregado');
  });

  test('lo prometido en días laborables se salta el fin de semana y los festivos', () => {
    const promised = (from: string, days: number) =>
      promisedDay(new Date(from), days).toISOString();
    // De un viernes al martes, y con el cambio de hora de por medio.
    expect(promised('2026-10-23T08:00:00Z', 2)).toBe('2026-10-27T22:59:59.999Z');
    expect(promised('2026-12-24T08:00:00Z', 1)).toBe('2026-12-28T22:59:59.999Z');
  });

  test('la nueva dirección deja al menos tres días para mandarlo (R4A-13)', async () => {
    const id = await returning();
    env.at(13, 12);
    await env.tienda.seller.saveReturnAddress(ANA, 'Carrer Nou 9, Lleida');
    expect((await told(CARLA)).map(({ kind }) => kind)).toEqual(['tienda.returnReady']);
    env.at(16, 12);
    expect(await status(id)).toBe('devolucion');
    env.at(17, 1);
    expect(await status(id)).toBe('entregado');
  });

  test('cien cobros no esconden una reclamación, y van en un aviso por día (R4A-07)', async () => {
    const cup = await env.sell(ANA, { priceCents: 100, variants: [{ name: '', stock: 200 }] });
    const buy = async () => (await env.buy(env.order([line(cup)], 500)))[0]!.id;
    const claimed = await buy();
    const { id } = await shipped();
    for (const one of [claimed, id]) await env.tienda.seller.ship(ANA, one, '');
    await env.tienda.orders.receive(CARLA, id);
    env.later(5 * DAY);
    await env.tienda.orders.claim(CARLA, claimed, said('No está'));
    await env.tienda.seller.dispute(ANA, claimed, 'Consta entregado');
    env.later(11 * DAY);
    await env.tienda.settle();
    expect((await told(ANA)).map(({ kind, others }) => [kind, others])).toEqual([
      ['tienda.paid', 0],
    ]);
    await env.tienda.orders.decide(claimed, { refund: false, answer: 'Consta su firma' });
    await env.tienda.orders.reopen(claimed);
    // Volver a abrirlo se cuenta a las dos partes como lo que es (R4A-10).
    expect((await told(ANA)).map(({ kind }) => kind).sort()).toEqual([
      'tienda.paid',
      'tienda.review',
    ]);
    expect((await told(CARLA)).map(({ kind }) => kind)).toEqual(['tienda.review']);
  });

  test('el día prometido se recuerda a la tienda (R4B-10)', async () => {
    const { order } = await bought();
    expect((await told(ANA)).map(({ kind }) => kind)).toEqual(['tienda.order']);
    const { promisedBy } = await env.tienda.seller.sale(ANA, order.id);
    env.later(new Date(promisedBy!).getTime() - Date.now() - env.clock.offsetMs - 1_000);
    expect(await told(ANA)).toMatchObject([{ kind: 'tienda.dispatch', ref: order.id, others: 0 }]);
    await bought();
    // La recién vendida sale otro día; las de un mismo día van juntas.
    expect((await told(ANA)).map(({ kind }) => kind).sort()).toEqual([
      'tienda.dispatch',
      'tienda.order',
    ]);
    await expect(env.tienda.seller.sale(BLAI, order.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('quien se arrepiente de devolver se lo queda y puede volver a pedirlo', async () => {
    const id = await returning();
    expect(await env.tienda.orders.keep(CARLA, id)).toMatchObject({ status: 'entregado' });
    expect(await env.tienda.orders.askReturn(CARLA, id, said('Ahora sí'))).toMatchObject({
      status: 'devolucion',
      returnText: 'Ahora sí',
    });
  });

  test('«No me ha llegado» para el cobro, y sin respuesta de la tienda se devuelve', async () => {
    const { id } = await shipped();
    env.later(12 * DAY);
    // Dado por entregado sin que nadie lo confirmara: aún se puede reclamar.
    const claimed = await env.tienda.orders.claim(CARLA, id, said('No está'));
    expect(claimed).toMatchObject({ status: 'incidencia', claimText: 'No está' });
    expect(await sale()).toMatchObject({ status: 'incidencia', payAt: null });
    env.later(6 * DAY);
    await env.tienda.settle();
    expect(await status(id)).toBe('incidencia');
    env.later(2 * DAY);
    await env.tienda.settle();
    expect(await status(id)).toBe('devuelto');
    expect(balances()).toEqual([START, START]);
  });

  test('si al final llega, la reclamación se retira; confirmado, ya no se puede reclamar', async () => {
    const { id } = await shipped();
    // Recién enviado, lo normal es que esté de camino.
    expect((await env.tienda.orders.get(CARLA, id)).canClaim).toBe(false);
    await expect(env.tienda.orders.claim(CARLA, id, said(''))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    env.later(5 * DAY);
    await env.tienda.orders.claim(CARLA, id, said(''));
    expect(await env.tienda.orders.receive(CARLA, id)).toMatchObject({
      status: 'entregado',
      claimText: '',
    });
    await expect(env.tienda.orders.claim(CARLA, id, said(''))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test.each([
    [true as const, 'devuelto', START, START],
    [false as const, 'entregado', START - 2_400, START + 2_200],
  ])('si no se ponen de acuerdo decide el equipo (devolver: %s)', async (refund, after, b, s) => {
    const { id } = await shipped();
    const decision = { refund, answer: 'Lo dice su firma' };
    env.later(5 * DAY);
    await env.tienda.orders.claim(CARLA, id, said('No está'));
    await expect(env.tienda.orders.decide(id, decision)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await env.tienda.seller.dispute(ANA, id, 'Consta entregado');
    // Mientras decide no corre ningún plazo.
    env.later(60 * DAY);
    await env.tienda.settle();
    expect(await env.tienda.orders.get(CARLA, id)).toMatchObject({
      status: 'incidencia',
      deadline: null,
      disputeText: 'Consta entregado',
    });
    const [dispute] = await env.tienda.orders.disputes();
    expect(dispute).toMatchObject({
      ...{ orderId: id, kind: 'incidencia', buyerText: 'No está' },
      customerHistory: { orders: 1, claims: 1 },
      shopHistory: { orders: 1, claims: 1 },
    });
    expect(JSON.stringify(dispute)).not.toContain('Carrer Major');
    await env.tienda.orders.decide(id, decision);
    expect(await status(id)).toBe(after);
    // Sin razón en que no llegó, le quedan sus días para devolverlo.
    const { returnUntil, decisionText } = await env.tienda.orders.get(CARLA, id);
    expect([!!returnUntil, decisionText]).toEqual([!refund, 'Lo dice su firma']);
    env.later(15 * DAY);
    await env.tienda.settle();
    expect(balances()).toEqual([b, s]);
    expect(await env.tienda.orders.disputes()).toEqual([]);
  });

  test('avisa de lo que cierra un plazo y de lo que se da por entregado', async () => {
    const kinds = async (accountId: string) =>
      (await env.tienda.center.notices!({ accountId } as never)).map((notice) => notice.kind);
    const { id } = await shipped();
    env.later(11 * DAY);
    expect(await kinds(CARLA)).toEqual(['tienda.delivered']);
    await env.tienda.orders.claim(CARLA, id, said(''));
    env.later(8 * DAY);
    await env.tienda.settle();
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([
      ['tienda.refunded'],
      ['tienda.refunded'],
    ]);
    expect(await env.tienda.orders.get(CARLA, id)).toMatchObject({
      returnedBy: 'plazo',
      deliveredAt: null,
    });
    await bought();
    env.later(8 * DAY);
    await env.tienda.settle();
    expect(await kinds(ANA)).toContain('tienda.cancelled');
  });

  /** Devolución pedida a una tienda que no ha dicho a dónde. */
  const noAddress = async () => {
    const { order } = await bought();
    await env.tienda.ctx.db.update(shops).set({ returnAddress: '' });
    await env.tienda.seller.ship(ANA, order.id, '');
    await env.tienda.orders.receive(CARLA, order.id);
    await env.tienda.orders.askReturn(CARLA, order.id, said(''));
    return order.id;
  };

  test('sin dirección de devolución el plazo es de la tienda, y si no la pone se devuelve', async () => {
    const first = await noAddress();
    expect((await env.tienda.seller.panel(ANA)).pending).toBe(1);
    await expect(env.tienda.orders.sendReturn(CARLA, first, '')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    env.later(6 * DAY);
    // Al ponerla, quien compró tiene sus catorce días enteros.
    await env.openShop(ANA, 'Barro y Sal', 400);
    env.later(13 * DAY);
    expect(await env.tienda.orders.get(CARLA, first)).toMatchObject({
      status: 'devolucion',
      returnAddress: 'Carrer Forn 3, Lleida',
    });
    const second = await noAddress();
    env.later(8 * DAY);
    await env.tienda.settle();
    expect(await status(second)).toBe('devuelto');
  });

  test('quien devuelve sabe a dónde, cuándo se acaba el plazo y que se cerró (R3A-01)', async () => {
    const kinds = async () =>
      (await env.tienda.center.notices!({ accountId: CARLA } as never)).map(({ kind }) => kind);
    const id = await noAddress();
    expect(await kinds()).toEqual([]);
    // Con una medida no puede vender, pero sí recuperar lo que le devuelven.
    env.people.banned.add(ANA);
    await env.tienda.seller.saveReturnAddress(ANA, 'Carrer Nou 9, Lleida');
    expect(await kinds()).toEqual(['tienda.returnReady']);
    env.later(12 * DAY);
    expect(await kinds()).toEqual(['tienda.returnEnding']);
    env.later(3 * DAY);
    expect(await kinds()).toEqual(['tienda.returnLapsed']);
    expect(await env.tienda.orders.get(CARLA, id)).toMatchObject({
      ...{ status: 'entregado', returnLapsed: true },
    });
  });

  test('lo retirado por moderación no se envía, y quien ya lo tiene se entera (R3A-06)', async () => {
    const cup = await env.sell(ANA);
    const buy = async () => (await env.buy(env.order([line(cup)], 2_400)))[0]!.id;
    const [sent, unsent] = [await buy(), await buy()];
    await env.tienda.seller.ship(ANA, sent, '');
    const evidence = await env.tienda.moderation.evidence('producto', cup.id, []);
    expect(evidence).toMatchObject({
      ...{ about: '20,00 € · hogar · de Barro y Sal', cancels: { orders: 1, cents: 2_400 } },
    });
    await env.tienda.moderation.remove('producto', cup.id);
    expect(await env.tienda.orders.get(CARLA, unsent)).toMatchObject({
      ...{ status: 'cancelado', cancelledBy: 'lumen', items: [{ recalled: true }] },
    });
    expect(await env.tienda.orders.get(CARLA, sent)).toMatchObject({ items: [{ recalled: true }] });
    expect(balances()).toEqual([START - 2_400, START]);
    expect((await told(CARLA)).filter(({ ref }) => ref === sent).map(({ kind }) => kind)).toEqual([
      'tienda.shipped',
      'tienda.recalled',
    ]);
  });

  test('al cerrar una cuenta se devuelve lo que no ha salido, compre o venda, y se avisa', async () => {
    await env.openShop(BLAI, 'Moda Nord');
    const [cup, shirt] = [await env.sell(ANA), await env.sell(BLAI)];
    const [sent] = await env.buy(env.order([line(cup)], 2_400));
    await env.tienda.seller.ship(ANA, sent!.id, '');
    const [fromAna] = await env.buy(env.order([line(cup)], 2_400));
    const [fromBlai] = await env.buy(env.order([line(shirt)], 2_000));
    await env.tienda.orders.cancelUnsent({ accountId: ANA });
    expect(await status(sent!.id)).toBe('enviado');
    expect(await status(fromAna!.id)).toBe('cancelado');
    expect(await status(fromBlai!.id)).toBe('preparando');
    await env.tienda.orders.cancelUnsent({ accountId: CARLA });
    expect(await status(fromBlai!.id)).toBe('cancelado');
    expect((await told(BLAI)).map(({ kind }) => kind)).toEqual(['tienda.cancelled']);
    expect(balances()[0]).toBe(START - 2_400);
  });

  test('a quien se cerró por estafa no se le ingresa nada sin que soporte lo apruebe', async () => {
    const { order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, '');
    await env.tienda.orders.receive(CARLA, order.id);
    env.people.held.add(ANA);
    env.later(40 * DAY);
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBe(START);
    env.people.held.delete(ANA);
    await env.tienda.settle();
    expect(env.wallet.balance(ANA)).toBeGreaterThan(START);
  });

  /** Devuelto y mandado, pero la tienda no está de acuerdo. */
  const disputedReturn = async () => {
    const { id } = await shipped();
    await env.tienda.orders.receive(CARLA, id);
    await env.tienda.orders.askReturn(CARLA, id, said(''));
    await env.tienda.orders.sendReturn(CARLA, id, '');
    await env.tienda.seller.dispute(ANA, id, 'Está usado');
    return id;
  };

  test('una decisión equivocada se corrige antes de ingresar (R3A-08)', async () => {
    const id = await disputedReturn();
    const answer = 'Se ve en la foto';
    env.later(20 * DAY);
    await env.tienda.orders.decide(id, { refund: false, answer });
    env.later(6 * DAY);
    await env.tienda.settle();
    expect(await env.tienda.orders.decided()).toMatchObject([
      { orderId: id, decisionText: answer },
    ]);
    // Quien compró sabe hasta cuándo puede pedir que se mire otra vez (R7A-02).
    const { reviewUntil } = await env.tienda.orders.get(CARLA, id);
    expect(reviewUntil).toBe((await sale()).payAt);
    await env.tienda.orders.reopen(id);
    expect(await env.tienda.orders.disputes()).toMatchObject([{ kind: 'devolucion' }]);
    await env.tienda.orders.decide(id, { refund: false, answer });
    env.later(8 * DAY);
    await env.tienda.settle();
    expect(balances()).toEqual([START - 2_400, START + 2_200]);
    expect((await env.tienda.orders.get(CARLA, id)).reviewUntil).toBeNull();
    await expect(env.tienda.orders.reopen(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // El número que ve quien escribe a soporte lleva al pedido.
    expect(await env.tienda.orders.numbered(id.slice(-8))).toMatchObject([{ orderId: id }]);
  });

  test('un ingreso hecho sin respuesta no deja reabrirlo: no se paga dos veces (R8A-02)', async () => {
    const id = await disputedReturn();
    await env.tienda.orders.decide(id, { refund: false, answer: 'Se ve en la foto' });
    env.later(8 * DAY);
    env.wallet.fault = { on: 'payout', lost: true };
    await env.tienda.settle().catch(() => undefined);
    expect(await env.tienda.orders.decided()).toEqual([]);
    await expect(env.tienda.orders.reopen(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await env.tienda.settle();
    expect(balances()).toEqual([START - 2_400, START + 2_200]);
    // Solo queda la comisión.
    expect(env.wallet.kept).toBe(200);
  });

  test('un «no ha llegado» decidido por error vuelve a revisión', async () => {
    const { id } = await shipped();
    env.later(5 * DAY);
    await env.tienda.orders.claim(CARLA, id, said('No está'));
    await env.tienda.seller.dispute(ANA, id, 'Consta entregado');
    await env.tienda.orders.decide(id, { refund: false, answer: 'Consta su firma' });
    await env.tienda.orders.reopen(id);
    // Mientras se discute si llegó, no se da por entregado (R7A-01).
    env.later(11 * DAY);
    expect((await env.tienda.orders.get(CARLA, id)).deliveredAt).toBeNull();
    expect(await env.tienda.orders.disputes()).toMatchObject([
      { deliveredAt: null, deliveryAssumed: false },
    ]);
    expect(await env.tienda.orders.disputes()).toMatchObject([
      { kind: 'incidencia', buyerText: 'No está', shopText: 'Consta entregado', decidedAt: null },
    ]);
    // Lo que se dijo de aquello no contesta a la devolución que venga después (R5A-03).
    await env.tienda.orders.decide(id, { refund: false, answer: 'Consta su firma' });
    expect(await env.tienda.orders.byId(id)).toMatchObject([{ canReopen: true }]);
    await env.tienda.orders.askReturn(CARLA, id, said('No me sirve'));
    // Si al final se lo queda, aquella decisión ya no cuenta: confirmó que lo tenía (R7A-06).
    await env.tienda.orders.keep(CARLA, id);
    expect(await env.tienda.orders.get(CARLA, id)).toMatchObject({
      ...{ status: 'entregado', decided: false, reviewUntil: null },
    });
    expect(await env.tienda.orders.byId(id)).toMatchObject([{ canReopen: false }]);
    await expect(env.tienda.orders.reopen(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await env.tienda.orders.askReturn(CARLA, id, said('No me sirve'));
    await env.tienda.orders.sendReturn(CARLA, id, 'VUELTA1');
    expect(await sale()).toMatchObject({
      ...{ status: 'devolucion', disputeText: '', decisionText: '' },
    });
    await env.tienda.seller.dispute(ANA, id, 'Ha llegado roto');
    expect(await sale()).toMatchObject({ disputeText: 'Ha llegado roto' });
  });

  test('quien reclama siempre deja de cobrar por el silencio de la tienda: lo mira el equipo', async () => {
    const ids: string[] = [];
    for (let n = 0; n < 4; n += 1) ids.push((await shipped()).id);
    env.later(5 * DAY);
    for (const id of ids.slice(1)) await env.tienda.orders.claim(CARLA, id, said(''));
    // Un seguimiento que nadie comprueba no libra de la revisión (R3A-02).
    await env.tienda.orders.receive(CARLA, ids[0]!);
    await env.tienda.orders.askReturn(CARLA, ids[0]!, said(''));
    env.later(8 * DAY);
    await env.tienda.settle();
    await env.tienda.orders.sendReturn(CARLA, ids[0]!, '1');
    env.later(15 * DAY);
    await env.tienda.settle();
    const states = await Promise.all(ids.map(status));
    expect(states.filter((state) => state === 'devuelto')).toHaveLength(3);
    expect(await env.tienda.orders.disputes()).toMatchObject([{ shopText: '' }]);
    const told = (accountId: string) => env.tienda.center.notices!({ accountId } as never);
    for (const who of [ANA, CARLA])
      expect((await told(who)).map(({ kind }) => kind)).toContain('tienda.review');
    // Aunque ya lo mire el equipo, la tienda aún puede contar su versión.
    await env.tienda.seller.dispute(ANA, ids[0]!, 'Me llegó vacío');
    expect(await env.tienda.orders.disputes()).toMatchObject([{ shopText: 'Me llegó vacío' }]);
  });

  test('un cobro que otro envío dejó sin intento se devuelve igual', async () => {
    const cup = await env.sell(ANA);
    const input = env.order([line(cup)], 2_400);
    const { charge } = env.wallet;
    // Mientras se cobra, a un segundo envío con la misma clave Banco le dice que no y lo borra.
    env.wallet.charge = async (...args) => {
      const paid = await charge(...args);
      await env.tienda.ctx.db.delete(purchases);
      return paid;
    };
    await expect(env.buy(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(env.wallet.balance(CARLA)).toBe(START);
  });

  test('la nota no cuenta a quien lo devolvió todo ni a quien tiene una medida', async () => {
    const { product, id } = await shipped();
    await env.tienda.orders.receive(CARLA, id);
    const [again] = await env.buy(env.order([line(product)], 2_400));
    await env.tienda.seller.ship(ANA, again!.id, '');
    await env.tienda.orders.receive(CARLA, again!.id);
    await env.tienda.reviews.save(CARLA, product.id, { stars: 1, text: '' });
    const rating = async () => (await env.tienda.catalog.get(BLAI, product.id)).rating;
    await env.tienda.orders.askReturn(CARLA, again!.id, said(''));
    await env.tienda.seller.refund(ANA, again!.id);
    expect(await rating()).toEqual({ average: 1, count: 1 });
    await env.tienda.reviews.setAuthorOut(CARLA, true);
    expect(await rating()).toBeNull();
    await env.tienda.reviews.setAuthorOut(CARLA, false);
    await env.tienda.orders.askReturn(CARLA, id, said(''));
    await env.tienda.seller.refund(ANA, id);
    expect(await rating()).toBeNull();
  });

  test('la tienda dice cuántos de sus pedidos acaban mal, cuando ya son bastantes', async () => {
    const cup = await env.sell(ANA, { variants: [{ name: '', stock: 50 }] });
    const percent = async () => (await env.tienda.catalog.get(CARLA, cup.id)).shop.problemPercent;
    for (let n = 0; n < 10; n += 1) {
      expect(await percent()).toBeNull();
      const [order] = await env.buy(env.order([line(cup)], 2_400));
      if (n < 2) await env.tienda.seller.reject(ANA, order!.id);
    }
    expect(await percent()).toBe(20);
  });

  test('una devolución solo se discute cuando la han mandado', async () => {
    const id = await returning();
    const dispute = () => env.tienda.seller.dispute(ANA, id, 'Ha venido vacía');
    await expect(dispute()).rejects.toMatchObject({ code: 'CONFLICT' });
    await env.tienda.orders.sendReturn(CARLA, id, '');
    await dispute();
    expect(await env.tienda.orders.disputes()).toMatchObject([{ kind: 'devolucion' }]);
    await env.tienda.orders.decide(id, { refund: false, answer: 'Se ve en la foto' });
    // Aquí la decisión cierra la devolución para siempre.
    expect(await env.tienda.orders.get(CARLA, id)).toMatchObject({
      ...{ status: 'entregado', upheld: true, returnUntil: null },
    });
    // Tiene que mandarlo otra vez: vuelve a ver a dónde.
    expect((await sale()).address).toContain('Carrer Major');
  });

  test('comprar y cancelar sin parar se frena por un día', async () => {
    const cup = await env.sell(ANA);
    const buy = () => env.buy(env.order([line(cup)], 2_400));
    for (let n = 0; n < 5; n += 1) {
      const [order] = await buy();
      await env.tienda.orders.cancel(CARLA, order!.id);
    }
    await expect(buy()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    env.later(DAY + 1);
    expect(await buy()).toHaveLength(1);
  });

  test('la dirección se borra a los 90 días de cerrarse', async () => {
    const { order } = await bought();
    await env.tienda.orders.cancel(CARLA, order.id);
    env.later(89 * DAY);
    await env.tienda.settle();
    const address = async () => (await env.tienda.orders.get(CARLA, order.id)).address;
    expect(await address()).toContain('Carrer Major');
    env.later(2 * DAY);
    await env.tienda.settle();
    expect(await address()).toBe('');
  });

  test('avisa a cada parte de lo que le toca', async () => {
    const { order } = await bought();
    const kinds = async (accountId: string) =>
      (await env.tienda.center.notices!({ accountId } as never)).map((notice) => notice.kind);
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([['tienda.order'], []]);
    await env.tienda.seller.ship(ANA, order.id, '');
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([[], ['tienda.shipped']]);
    await env.tienda.orders.receive(CARLA, order.id);
    await env.tienda.orders.askReturn(CARLA, order.id, said(''));
    // Hasta que no lo manda, la tienda no tiene nada que hacer, pero lo sabe y no cuenta con cobrarlo.
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([['tienda.returnAsked'], []]);
    expect((await env.tienda.seller.panel(ANA)).toCollectCents).toBe(0);
    await env.tienda.orders.sendReturn(CARLA, order.id, '');
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([['tienda.returnComing'], []]);
    await env.tienda.seller.dispute(ANA, order.id, 'Está usado');
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([[], ['tienda.disputed']]);
    await env.tienda.orders.decide(order.id, { refund: true, answer: 'No se ve usado' });
    expect([await kinds(ANA), await kinds(CARLA)]).toEqual([
      ['tienda.verdict'],
      ['tienda.verdict'],
    ]);
    const [next] = await env.buy(env.order([line(await env.sell(ANA))], 2_400));
    await env.tienda.seller.reject(ANA, next!.id);
    expect(await kinds(CARLA)).toContain('tienda.cancelled');
  });
});

describe('Compras a medias', () => {
  test('si cambia el precio antes de reintentar, lo cobrado vuelve en el acto', async () => {
    const { cup, input } = await halfPaid();
    await env.tienda.seller.saveProduct(ANA, cup.id, {
      ...{ name: cup.name, description: '', category: cup.category, photoIds: cup.photoIds },
      ...{ priceCents: 3_000, variants: [{ id: cup.variants[0]!.id, name: '', stock: 5 }] },
    });
    await expect(env.buy(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(env.wallet.balance(CARLA)).toBe(START);
  });

  test('un cobro sin pedido se devuelve antes de cerrar la cuenta', async () => {
    await halfPaid();
    env.wallet.fault = { on: 'refund', lost: false };
    await expect(env.tienda.assertSettled(CARLA)).rejects.toMatchObject({ code: 'ORDERS_OPEN' });
    await env.tienda.assertSettled(CARLA);
    expect(env.wallet.balance(CARLA)).toBe(START);
  });

  test('si se agota y además falla la devolución, se dice que se agotó y se devuelve luego', async () => {
    const cup = await env.sell(ANA, { variants: [{ name: '', stock: 1 }] });
    env.wallet.fault = { on: 'refund', lost: false };
    const results = await Promise.allSettled([
      env.buy(env.order([line(cup)], 2_400)),
      env.buy(env.order([line(cup)], 2_400), DANI),
    ]);
    const failed = results.find((result) => result.status === 'rejected');
    expect(failed?.reason).toMatchObject({ code: 'CONFLICT' });
    env.later(11 * 60_000);
    await env.tienda.settle();
    expect(env.wallet.balance(CARLA) + env.wallet.balance(DANI)).toBe(2 * START - 2_400);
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
    expect(await reviews.list(CARLA, product.id)).toMatchObject({ canReview: false, reviews: [] });
    expect((await catalog.get(CARLA, product.id)).rating).toBeNull();
    await expect(review(1)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await moderation.restore('resena', id);
    expect(await reviews.list(DANI, product.id)).toEqual(seen);
    // La de una cuenta con una medida tampoco se ve, y vuelve al levantarla.
    env.people.banned.add(CARLA);
    expect((await reviews.list(DANI, product.id)).reviews).toEqual([]);
    env.people.banned.delete(CARLA);
    expect(
      await moderation.ownerOf('cuenta', (await catalog.get(DANI, product.id)).shop.id),
    ).toEqual({ accountId: ANA });
  });

  test('una opinión se borra, se denuncia y, si se devuelve el producto, no cuenta', async () => {
    const { product, order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, '');
    await env.tienda.orders.receive(CARLA, order.id);
    const { reviews, moderation, catalog, orders } = env.tienda;
    const save = () => reviews.save(CARLA, product.id, { stars: 5, text: 'Bonita' });
    const rating = async () => (await catalog.get(DANI, product.id)).rating;
    await save();
    await reviews.remove(CARLA, product.id);
    expect(await rating()).toBeNull();
    const id = await save();
    const report = { reason: 'otro', text: 'Es falsa' } as const;
    expect(await moderation.report(ANA, 'resena', id, report)).toMatchObject({
      accountId: CARLA,
    });
    await moderation.remove('resena', id);
    // Retirada: ni borrarla y escribir otra la devuelve.
    await reviews.remove(CARLA, product.id);
    await expect(save()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await reviews.list(DANI, product.id)).reviews).toEqual([]);
    await moderation.restore('resena', id);
    expect(await rating()).toEqual({ average: 5, count: 1 });
    await orders.askReturn(CARLA, order.id, said(''));
    await env.tienda.seller.refund(ANA, order.id);
    expect(await rating()).toBeNull();
    expect((await reviews.list(DANI, product.id)).reviews).toMatchObject([{ returned: true }]);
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
    expect(await env.tienda.exportAccount(ANA)).toMatchObject({
      shop: { name: 'Barro y Sal' },
      sales: [{ orderId: order.id }],
    });
    expect(await env.tienda.exportAccount(DANI)).toBeNull();
    await env.tienda.purgeAccount(CARLA);
    expect(env.wallet.balance(CARLA)).toBe(START);
    expect(await sale()).toMatchObject({ status: 'cancelado', address: '' });
    await env.tienda.purgeAccount(ANA);
    await expect(env.tienda.catalog.get(DANI, product.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await env.tienda.seller.panel(ANA)).shop).toBeNull();
    // De lo que vendía no queda nada escrito (R8A-01).
    const left = await env.tienda.moderation.evidence('producto', product.id, []);
    expect(JSON.stringify(left)).not.toContain(product.name);
  });

  test('la página de una tienda lleva su nota media y lo que ha vendido (R8B-10)', async () => {
    const { product, order } = await bought();
    const shop = () => env.tienda.catalog.shop(CARLA, product.shop.id);
    expect(await shop()).toMatchObject({ rating: null });
    await env.tienda.seller.ship(ANA, order.id, '');
    await env.tienda.orders.receive(CARLA, order.id);
    await env.tienda.reviews.save(CARLA, product.id, { stars: 4, text: '' });
    expect(await shop()).toMatchObject({ rating: { average: 4, count: 1 }, sold: 1 });
  });
});

describe('Quién vende y las fotos de una reclamación (NUC-06, TIE-05)', () => {
  test('una tienda nueva dice quién vende, y cualquiera lo lee antes de pagar', async () => {
    const shopId = (await env.sell(ANA)).shop.id;
    expect(await env.tienda.catalog.seller(CARLA, shopId)).toEqual({ business: BUSINESS });
    expect((await env.tienda.seller.panel(ANA)).business).toEqual(BUSINESS);
    const input = { name: 'Moda Nord', description: '', returnAddress: '' };
    const rest = { shippingCents: 0, dispatchDays: 2 };
    await expect(env.tienda.seller.saveShop(BLAI, { ...input, ...rest })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    // Una app que no los conoce cambia el resto sin borrarlos.
    await env.tienda.seller.saveShop(ANA, { ...input, ...rest, name: 'Barro y Sal' });
    expect(await env.tienda.catalog.seller(CARLA, shopId)).toEqual({ business: BUSINESS });
  });

  test('las fotos las ven la tienda y quien reclama, y se van al acabar', async () => {
    // Quien no ha comprado nada no tiene qué enseñar.
    await expect(env.photo(CARLA)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const { order } = await bought();
    await env.tienda.seller.ship(ANA, order.id, 'ES123');
    const mine = await env.photo(CARLA);
    env.later(3 * DAY);
    await env.tienda.orders.receive(CARLA, order.id);
    const foreign = await env.photo(ANA);
    await expect(
      env.tienda.orders.askReturn(CARLA, order.id, said('Llegó rota', [foreign])),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await env.tienda.orders.askReturn(CARLA, order.id, said('Llegó rota', [mine]));
    expect((await sale()).claimPhotoIds).toEqual([mine]);
    expect((await env.tienda.orders.get(CARLA, order.id)).claimPhotoIds).toEqual([mine]);
    expect((await env.tienda.photos.open(ANA, mine)).size).toBeGreaterThan(0);
    await expect(env.tienda.photos.open(DANI, mine)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Mientras se decide no se borra por suelta.
    env.later(2 * DAY);
    await env.tienda.settle();
    expect((await env.tienda.photos.open(CARLA, mine)).size).toBeGreaterThan(0);
  });
});
