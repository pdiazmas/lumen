/** Lo que Banco cuenta: avisos, compras rechazadas y el detalle de un movimiento (USO-03 a 13). */
import { nextWorkday, type CardPurchase, type NoticeKind } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { addDays, dayOf } from '../calendar';
import { sandboxIban } from '../index';
import {
  balance,
  env,
  JORDI,
  LAIA,
  MARTA,
  MINUTE,
  OPENING,
  pay,
  topup,
  useWallet,
  viewer,
  wallet,
} from './support';

useWallet();

const DAY = 24 * 60 * MINUTE;
const notices = async (who: string, kind: NoticeKind) =>
  (await wallet().center.notices!(viewer(who))).filter((notice) => notice.kind === kind);
const card = () => wallet().cards.create(MARTA, { kind: 'virtual' });
const buy = (cardId: string, over: Partial<CardPurchase> = {}) =>
  wallet().cards.purchase(MARTA, cardId, {
    amountCents: 1200,
    merchant: 'Bazar',
    channel: 'online',
    abroad: false,
    category: null,
    idempotencyKey: uuidv7(),
    ...over,
  });

describe('Avisos', () => {
  const plan = (every: 'una-vez' | 'mensual') =>
    wallet().scheduled.create(MARTA, {
      to: LAIA,
      amountCents: 1000,
      concept: 'Alquiler',
      every,
      startsOn: addDays(dayOf(env.clock.now()), 1),
    });

  test('el dinero de quien ya no tiene cuenta también avisa, sin decir de quién es', async () => {
    await topup(MARTA, 5000);
    await pay(MARTA, LAIA, 1250);
    env.identity.remove(MARTA);
    expect(await notices(LAIA, 'banco.income')).toMatchObject([{ detail: '1250', actors: [] }]);
  });

  test('un programado que sale avisa a quien paga, y un envío hecho a mano no', async () => {
    await topup(MARTA, 5000);
    await plan('una-vez');
    await pay(MARTA, LAIA, 100);
    env.clock.offsetMs += DAY;
    await wallet().scheduled.runDue();
    expect(await notices(MARTA, 'banco.scheduledPaid')).toMatchObject([
      { detail: '1000', actors: [{ accountId: LAIA }] },
    ]);
    expect(await notices(MARTA, 'banco.payment')).toEqual([]);
    expect(await notices(LAIA, 'banco.payment')).toHaveLength(2);
  });

  test('cada fecha que falla avisa una vez, aunque la anterior también fallara', async () => {
    await plan('mensual');
    const seen = new Set<string>();
    for (let i = 0; i < 70; i++) {
      env.clock.offsetMs += DAY;
      await wallet().scheduled.runDue();
      for (const { id } of await notices(MARTA, 'banco.scheduledFailed')) seen.add(id);
    }
    expect(seen.size).toBe(3);
  });

  test('quien pide sabe si le han pagado o le han dicho que no', async () => {
    await topup(LAIA, 5000);
    const ask = (concept: string) =>
      wallet().requests.create(MARTA, { from: LAIA, amountCents: 700, concept });
    const [paid, declined, open] = [await ask('Cine'), await ask('Taxi'), await ask('Pan')];
    // Tres peticiones de la misma persona son una sola cara en Inicio.
    const [home] = await wallet().center.homeItems!(viewer(LAIA));
    expect(home).toMatchObject({ count: 3, actors: [{ accountId: MARTA }] });
    expect(home!.actors).toHaveLength(1);
    await wallet().requests.pay(LAIA, paid.id, { idempotencyKey: uuidv7() });
    await wallet().requests.decline(LAIA, declined.id);
    await wallet().requests.cancel(MARTA, open.id);
    expect(await notices(MARTA, 'banco.requestPaid')).toMatchObject([{ detail: '700' }]);
    expect(await notices(MARTA, 'banco.payment')).toEqual([]);
    expect(await notices(MARTA, 'banco.requestDeclined')).toMatchObject([{ ref: declined.id }]);
  });

  test('el presupuesto avisa al acercarse y al llegar, no si una devolución lo baja', async () => {
    await topup(MARTA, 20_000);
    const { id } = await card();
    expect(await notices(MARTA, 'banco.budget')).toEqual([]);
    await wallet().insights.setBudget(MARTA, 10_000);
    await buy(id, { amountCents: 7999 });
    expect(await notices(MARTA, 'banco.budget')).toEqual([]);
    await buy(id, { amountCents: 1 });
    expect(await notices(MARTA, 'banco.budget')).toMatchObject([{ detail: '80' }]);
    const extra = await wallet().merchants.charge(
      MARTA,
      { amountCents: 2000, merchant: 'Can Segre', idempotencyKey: uuidv7() },
      'comida',
    );
    expect(await notices(MARTA, 'banco.budget')).toMatchObject([{ detail: '100' }]);
    await wallet().merchants.refund(MARTA, {
      movementId: extra.id,
      amountCents: 2000,
      idempotencyKey: uuidv7(),
    });
    await wallet().insights.setBudget(MARTA, 15_000);
    expect(await notices(MARTA, 'banco.budget')).toEqual([]);
  });
});

test('una compra rechazada dice por qué, avisa y solo la ve su titular', async () => {
  await topup(MARTA, 200_000);
  const { id } = await card();
  const refused = async (over: Partial<CardPurchase> = {}) => {
    await expect(buy(id, over)).rejects.toMatchObject({
      code: expect.stringMatching(/CARD_DECLINED|INSUFFICIENT_FUNDS/),
    });
    return (await wallet().cards.declines(MARTA, id))[0]!.reason;
  };
  await wallet().cards.update(MARTA, id, {
    controls: { abroad: false, blockedCategories: ['juego'], contactless: false, atm: true },
  });
  expect(await refused({ abroad: true })).toBe('extranjero');
  expect(await refused({ category: 'juego' })).toBe('categoria');
  expect(await refused({ channel: 'contactless' })).toBe('canal');
  expect(await refused({ amountCents: 150_001 })).toBe('limite');
  await wallet().merchantBlocks.block(MARTA, 'Bazar');
  expect(await refused()).toBe('comercio');
  await wallet().fraud.hold(MARTA);
  expect(await refused({ channel: 'cajero', merchant: 'Cajero' })).toBe('seguridad');
  await wallet().cards.update(MARTA, id, {
    frozen: false,
    controls: { monthlyLimitCents: 500_000 },
  });
  expect(await refused({ merchant: 'Joyería', amountCents: 200_001 })).toBe('saldo');
  await wallet().cards.update(MARTA, id, { frozen: true });
  expect(await refused()).toBe('congelada');
  expect(await notices(MARTA, 'banco.cardDeclined')).toHaveLength(8);
  await expect(wallet().cards.declines(LAIA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await wallet().cards.cancel(MARTA, id);
  await expect(buy(id)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
  const { cardDeclines } = (await wallet().exportAccount(MARTA)) as unknown as {
    cardDeclines: { reason: string }[];
  };
  expect(cardDeclines.map((decline) => decline.reason)).toContain('cancelada');
});

describe('Detalle de un movimiento', () => {
  test('una transferencia ordinaria dice a dónde va y cuándo llega; quien la recibe no lo ve', async () => {
    env.clock.offsetMs += 8 * DAY;
    await topup(MARTA, 5000);
    const send = (iban: string, instant: boolean) =>
      wallet().sepa.send(MARTA, {
        iban,
        beneficiary: 'Casero',
        amountCents: 100,
        concept: 'Enero',
        instant,
        idempotencyKey: uuidv7(),
      });
    const iban = sandboxIban('0000000077');
    const arrivesOn = nextWorkday(dayOf(env.clock.now()));
    const slow = await send(iban, false);
    const of = async (who: string, id: string) => (await wallet().details.get(who, id)).transfer;
    expect(await of(MARTA, slow.id)).toEqual({ iban, concept: 'Enero', instant: false, arrivesOn });
    expect(await of(MARTA, (await send(iban, true)).id)).toMatchObject({ arrivesOn: null });
    const inside = await send((await wallet().accounts.require(LAIA)).iban!, false);
    expect(await of(MARTA, inside.id)).toMatchObject({ arrivesOn: null });
    expect(await of(LAIA, inside.id)).toBeNull();
    await expect(wallet().details.get(LAIA, slow.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    env.clock.offsetMs += 5 * DAY;
    expect(await of(MARTA, slow.id)).toMatchObject({ arrivesOn: null });
    // Ni fines de semana ni los festivos de las transferencias en la zona euro (R9A-07).
    const days = ['2026-12-24', '2026-12-31', '2027-03-25', '2028-04-13', '2029-04-30'];
    expect(days.map(nextWorkday)).toEqual([
      '2026-12-28',
      '2027-01-04',
      '2027-03-30',
      '2028-04-18',
      '2029-05-02',
    ]);
  });

  test('un cargo dice si está reclamado o su comercio bloqueado; un recibo, si se puede devolver', async () => {
    await topup(MARTA, 5000);
    const { id } = await card();
    const charge = await buy(id);
    const plain = { transfer: null, dispute: null, merchantBlocked: false, debit: null };
    expect(await wallet().details.get(MARTA, charge.id)).toEqual(plain);
    await wallet().disputes.open(MARTA, charge.id, { reason: 'duplicado', details: '' });
    await wallet().merchantBlocks.block(MARTA, 'BAZAR');
    expect(await wallet().details.get(MARTA, charge.id)).toMatchObject({
      dispute: { reason: 'duplicado', status: 'abierta' },
      merchantBlocked: true,
    });
    const collect = () =>
      wallet().debits.collect(MARTA, {
        creditor: 'Agua',
        amountCents: 100,
        idempotencyKey: uuidv7(),
      });
    const debit = async (movementId: string) =>
      (await wallet().details.get(MARTA, movementId)).debit;
    const [first, second] = [await collect(), await collect()];
    expect(await debit(first.id)).toEqual({ returned: false, returnable: true });
    await wallet().debits.giveBack(MARTA, first.id, uuidv7());
    expect(await debit(first.id)).toEqual({ returned: true, returnable: false });
    env.clock.offsetMs += 56 * DAY + MINUTE;
    expect(await debit(second.id)).toEqual({ returned: false, returnable: false });
    expect((await wallet().debits.list(MARTA)).debits.every((d) => !d.returnable)).toBe(true);
  });
});

test('topes: el de 30 días también cuenta, y una nómina no sale con los envíos parados', async () => {
  const person = '01900000-0000-7000-8000-0000000000b1';
  env.identity.add(person, 'nuria');
  await wallet().accounts.open(person, OPENING);
  await topup(MARTA, 1_000_000);
  await topup(MARTA, 1_000_000);
  for (let i = 0; i < 3; i++) {
    await pay(MARTA, LAIA, 300_000);
    env.clock.offsetMs += DAY + MINUTE;
  }
  await expect(pay(MARTA, LAIA, 100_001)).rejects.toMatchObject({ code: 'SPENDING_LIMIT' });
  await pay(MARTA, LAIA, 100_000);
  env.clock.offsetMs += 28 * DAY;
  await pay(MARTA, LAIA, 300_000);
  await wallet().fraud.hold(MARTA);
  const payroll = { to: LAIA, amountCents: 100, concept: '', idempotencyKey: uuidv7() };
  await expect(wallet().payments.payroll(MARTA, payroll, 'contrato:1')).rejects.toMatchObject({
    code: 'PAYMENTS_HELD',
  });
});

test('la baja no deja dinero en una hucha, y lo ya ganado se ingresa también sin verificar', async () => {
  await topup(MARTA, 1000);
  const pot = await wallet().pots.create(MARTA, { name: 'Viaje', goalCents: null });
  await wallet().pots.move(MARTA, pot.id, { amountCents: 1000, idempotencyKey: uuidv7() }, 'in');
  await expect(wallet().purgeAccount(MARTA)).rejects.toMatchObject({ code: 'BALANCE_REMAINING' });
  env.identity.add(JORDI, 'jordimas');
  await wallet().accounts.open(JORDI, OPENING);
  env.identity.add(JORDI, 'jordimas', false);
  const key = uuidv7();
  await topup(MARTA, 500);
  await wallet().merchants.charge(
    MARTA,
    { amountCents: 500, merchant: 'M', idempotencyKey: uuidv7() },
    'comida',
  );
  await wallet().merchants.payout(JORDI, { amountCents: 500, merchant: 'M', idempotencyKey: key });
  expect(await balance(JORDI)).toBe(500);
});
