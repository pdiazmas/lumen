import { uuidv7 } from '@lumen/crypto';
import { sandboxCardSecrets } from '../index';
import {
  balance,
  drain,
  env,
  LAIA,
  later,
  ledgerTotal,
  MARTA,
  MINUTE,
  NADIE,
  topup,
  wallet,
  useWallet,
} from './support';

useWallet();

describe('Tarjetas (BAN-03 a BAN-06, BAN-42, BAN-44)', () => {
  const buy = (cardId: string, change: Record<string, unknown> = {}, owner = MARTA) =>
    wallet().cards.purchase(owner, cardId, {
      amountCents: 1200,
      merchant: 'Librería Laie',
      channel: 'online',
      abroad: false,
      category: null,
      idempotencyKey: uuidv7(),
      ...change,
    });
  const declined = { code: 'CARD_DECLINED' };

  test('los números simulados pasan Luhn, no son de ninguna red y no se guardan', async () => {
    const { pan, cvv } = sandboxCardSecrets('sandbox:card:01900000-0000-7000-8000-0000000000aa');
    expect(pan).toMatch(/^999999\d{10}$/);
    const luhn = [...pan].reverse().reduce((sum, d, i) => {
      const n = Number(d) * (i % 2 ? 2 : 1);
      return sum + (n > 9 ? n - 9 : n);
    }, 0);
    expect(luhn % 10).toBe(0);
    expect(cvv).toMatch(/^\d{3}$/);
    const card = await wallet().cards.create(MARTA, { kind: 'virtual' });
    const details = await wallet().cards.details(MARTA, card.id);
    expect(details.pan.slice(-4)).toBe(card.last4);
    expect(details.expiry).toBe(card.expiry);
    const { rows } = await env.client.query('select * from wallet.cards');
    expect(JSON.stringify(rows)).not.toContain(details.pan);
    await expect(wallet().cards.details(LAIA, card.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('un comercio bloqueado no vuelve a cobrar con la tarjeta hasta que se desbloquea (BAN-07)', async () => {
    await topup(MARTA, 10_000);
    const card = await wallet().cards.create(MARTA, { kind: 'virtual' });
    await buy(card.id);
    await wallet().merchantBlocks.block(MARTA, 'Librería Laie');
    await wallet().merchantBlocks.block(MARTA, '  librería laie ');
    expect(await wallet().merchantBlocks.list(MARTA)).toMatchObject([
      { merchant: 'Librería Laie' },
    ]);
    await expect(buy(card.id, { merchant: 'LIBRERÍA LAIE' })).rejects.toMatchObject(declined);
    // Los demás comercios y las demás personas siguen igual.
    await buy(card.id, { merchant: 'Forn de pa' });
    expect(await wallet().merchantBlocks.list(LAIA)).toEqual([]);
    await wallet().merchantBlocks.unblock(MARTA, 'librería laie');
    await buy(card.id);
    await wallet().merchantBlocks.block(MARTA, 'Otro');
    await drain(MARTA, LAIA);
    await wallet().purgeAccount(MARTA);
    expect(await wallet().merchantBlocks.list(MARTA)).toEqual([]);
  });

  test('una virtual por persona, pocas desechables y la física llega sin activar', async () => {
    const virtual = await wallet().cards.create(MARTA, { kind: 'virtual' });
    expect(virtual).toMatchObject({
      kind: 'virtual',
      status: 'activa',
      holder: 'MARTASOLER',
      controls: { online: true, contactless: false, abroad: false, monthlyLimitCents: 150_000 },
    });
    await expect(wallet().cards.create(MARTA, { kind: 'virtual' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    for (let i = 0; i < 5; i++) await wallet().cards.create(MARTA, { kind: 'desechable' });
    await expect(wallet().cards.create(MARTA, { kind: 'desechable' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const order = { nameOnCard: 'Marta Soler', address: 'Carrer Major 1, Lleida' };
    const physical = await wallet().cards.orderPhysical(MARTA, order);
    expect(physical).toMatchObject({ status: 'pedida', holder: 'MARTA SOLER' });
    await expect(wallet().cards.orderPhysical(MARTA, order)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(wallet().cards.details(MARTA, physical.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(wallet().cards.update(MARTA, physical.id, { frozen: true })).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
    await expect(buy(physical.id)).rejects.toMatchObject(declined);
    expect(await wallet().cards.activate(MARTA, physical.id)).toMatchObject({ status: 'activa' });
    await expect(wallet().cards.activate(MARTA, physical.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await wallet().cards.list(MARTA)).cards).toHaveLength(7);
    await wallet().cards.cancel(MARTA, virtual.id);
    await expect(wallet().cards.get(MARTA, virtual.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(wallet().cards.create(NADIE, { kind: 'virtual' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('una compra sale del saldo, cuenta para el límite y no se repite con la misma clave', async () => {
    await topup(MARTA, 10_000);
    const card = await wallet().cards.create(MARTA, { kind: 'virtual' });
    const idempotencyKey = uuidv7();
    const first = await buy(card.id, { idempotencyKey });
    expect(first).toMatchObject({ kind: 'tarjeta', amountCents: -1200, concept: 'Librería Laie' });
    expect((await buy(card.id, { idempotencyKey })).id).toBe(first.id);
    expect(await balance(MARTA)).toBe(8800);
    expect(await wallet().cards.get(MARTA, card.id)).toMatchObject({ spentThisMonthCents: 1200 });
    const other = await wallet().cards.create(MARTA, { kind: 'desechable' });
    await expect(buy(other.id, { idempotencyKey })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(buy(card.id, { amountCents: 9000 })).rejects.toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
    });
    await expect(buy(card.id, {}, LAIA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await ledgerTotal()).toBe(0);
  });

  test('los controles deciden: congelada, canal, extranjero, categoría y límite mensual', async () => {
    await topup(MARTA, 500_000);
    const card = await wallet().cards.create(MARTA, { kind: 'virtual' });
    const set = (change: Parameters<ReturnType<typeof wallet>['cards']['update']>[2]) =>
      wallet().cards.update(MARTA, card.id, change);
    await set({ frozen: true });
    await expect(buy(card.id)).rejects.toMatchObject(declined);
    await set({ frozen: false });
    await expect(buy(card.id, { channel: 'contactless' })).rejects.toMatchObject(declined);
    await expect(buy(card.id, { channel: 'cajero' })).rejects.toMatchObject(declined);
    await expect(buy(card.id, { abroad: true })).rejects.toMatchObject(declined);
    await set({ controls: { abroad: true, atm: true, blockedCategories: ['juego'] } });
    await buy(card.id, { abroad: true });
    await buy(card.id, { channel: 'cajero', merchant: 'Cajero' });
    await expect(buy(card.id, { category: 'juego' })).rejects.toMatchObject(declined);
    await buy(card.id, { category: 'cripto' });
    await set({ controls: { online: false } });
    await expect(buy(card.id)).rejects.toMatchObject(declined);
    await set({ controls: { online: true, monthlyLimitCents: 5000 } });
    await expect(buy(card.id, { amountCents: 1500 })).rejects.toMatchObject(declined);
    await buy(card.id, { amountCents: 1400 });
    // Con el mes nuevo el límite vuelve a empezar.
    later(32 * 24 * 60 * MINUTE);
    await buy(card.id, { amountCents: 5000 });
  });

  test('la desechable se destruye tras su primer pago, aunque el pago se repita', async () => {
    await topup(MARTA, 5000);
    const card = await wallet().cards.create(MARTA, { kind: 'desechable' });
    const idempotencyKey = uuidv7();
    const first = await buy(card.id, { idempotencyKey });
    expect((await buy(card.id, { idempotencyKey })).id).toBe(first.id);
    await expect(buy(card.id)).rejects.toMatchObject(declined);
    expect((await wallet().cards.list(MARTA)).cards).toEqual([]);
  });

  test('la copia trae huchas y tarjetas y la baja las cierra sin datos personales', async () => {
    await topup(MARTA, 1000);
    await wallet().pots.create(MARTA, { name: 'Viaje', goalCents: null });
    await wallet().cards.orderPhysical(MARTA, {
      nameOnCard: 'Marta Soler',
      address: 'Carrer Major 1, Lleida',
    });
    expect(await wallet().exportAccount(MARTA)).toMatchObject({
      pots: [{ name: 'Viaje' }],
      cards: [{ kind: 'fisica' }],
    });
    await drain(MARTA, LAIA);
    await wallet().purgeAccount(MARTA);
    const { rows } = await env.client.query(
      `select c.status, c.name_on_card, c.shipping_address, p.name, p.closed_at is not null as closed
       from wallet.cards c, wallet.pots p`,
    );
    expect(rows).toEqual([
      { status: 'cancelada', name_on_card: null, shipping_address: null, name: '', closed: true },
    ]);
  });
});

describe('Huchas (BAN-13)', () => {
  const move = (potId: string, amountCents: number, direction: 'in' | 'out', key = uuidv7()) =>
    wallet().pots.move(MARTA, potId, { amountCents, idempotencyKey: key }, direction);

  test('apartar dinero lo saca del saldo, no cuenta como gasto y el libro sigue cuadrado', async () => {
    await topup(MARTA, 10_000);
    const pot = await wallet().pots.create(MARTA, { name: 'Viaje a Menorca', goalCents: 90_000 });
    const key = uuidv7();
    await move(pot.id, 6000, 'in', key);
    expect(await move(pot.id, 6000, 'in', key)).toMatchObject({ balanceCents: 6000 });
    expect(await move(pot.id, 1500, 'out')).toMatchObject({ balanceCents: 4500 });
    expect(await balance(MARTA)).toBe(5500);
    expect(await wallet().pots.list(MARTA)).toMatchObject({
      totalCents: 4500,
      pots: [{ name: 'Viaje a Menorca', goalCents: 90_000 }],
    });
    const all = await wallet().movements.list(MARTA, { filter: 'todo' });
    expect(all.movements.slice(0, 2)).toMatchObject([
      { kind: 'hucha', amountCents: 1500, concept: 'Viaje a Menorca', counterparty: null },
      { kind: 'hucha', amountCents: -6000 },
    ]);
    const spent = await wallet().movements.list(MARTA, { filter: 'gastos' });
    expect(spent.movements).toEqual([]);
    expect(await ledgerTotal()).toBe(0);
  });

  test('no se saca más de lo que hay ni se toca la hucha de otra persona', async () => {
    await topup(MARTA, 1000);
    const pot = await wallet().pots.create(MARTA, { name: 'Facturas', goalCents: null });
    await expect(move(pot.id, 2000, 'in')).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    await move(pot.id, 800, 'in');
    await expect(move(pot.id, 900, 'out')).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    const stranger = { amountCents: 100, idempotencyKey: uuidv7() };
    await expect(wallet().pots.move(LAIA, pot.id, stranger, 'out')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(wallet().pots.move(LAIA, NADIE, stranger, 'in')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(wallet().pots.close(LAIA, pot.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(wallet().pots.list(NADIE)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('cerrar una hucha devuelve su dinero a la cuenta; hay un tope de huchas', async () => {
    await topup(MARTA, 1000);
    const pot = await wallet().pots.create(MARTA, { name: 'Piso', goalCents: null });
    const empty = await wallet().pots.create(MARTA, { name: 'Vacía', goalCents: null });
    await move(pot.id, 700, 'in');
    await wallet().pots.close(MARTA, pot.id);
    await wallet().pots.close(MARTA, empty.id);
    expect(await balance(MARTA)).toBe(1000);
    expect((await wallet().pots.list(MARTA)).pots).toEqual([]);
    await expect(move(pot.id, 100, 'in')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    for (let i = 0; i < 20; i++) {
      await wallet().pots.create(MARTA, { name: `Hucha ${i}`, goalCents: null });
    }
    await expect(
      wallet().pots.create(MARTA, { name: 'Una más', goalCents: null }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
