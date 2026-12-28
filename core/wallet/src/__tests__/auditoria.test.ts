import { PENDING_REQUESTS_MAX } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { addDays, dayOf, idFrom, monthOf, monthRange, startOfDay } from '../calendar';
import { sandboxIban } from '../index';
import { nameKey } from '../names';
import { detectSubscriptions } from '../subscriptions';
import {
  balance,
  env,
  JORDI,
  LAIA,
  later,
  ledgerTotal,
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
const day = (offsetDays: number) => addDays(dayOf(env.clock.now()), offsetDays);
const PEOPLE = ['a', 'b', 'c', 'd'].map((letter, i) => ({
  id: `01900000-0000-7000-8000-0000000000a${i}`,
  username: `persona${letter}`,
}));
const openPeople = async () => {
  for (const { id, username } of PEOPLE) {
    env.identity.add(id, username);
    await wallet().accounts.open(id, OPENING);
  }
};
const charge = (origin: 'comida' | 'tienda', idempotencyKey = uuidv7(), amountCents = 2000) =>
  wallet().merchants.charge(MARTA, { amountCents, merchant: 'Can Segre', idempotencyKey }, origin);
const sepa = (over: Partial<Parameters<ReturnType<typeof wallet>['sepa']['send']>[1]> = {}) =>
  wallet().sepa.send(MARTA, {
    iban: sandboxIban('0000000077'),
    beneficiary: 'Fontanería Pons',
    concept: 'Factura 12',
    amountCents: 100,
    instant: false,
    idempotencyKey: uuidv7(),
    ...over,
  });
const ibanOf = async (ownerId: string) => (await wallet().accounts.require(ownerId)).iban!;

describe('Una clave, una operación', () => {
  test('la clave de un cobro de Comida no paga otro en la Tienda', async () => {
    await topup(MARTA, 10_000);
    const key = uuidv7();
    const paid = await charge('comida', key);
    expect((await charge('comida', key)).id).toBe(paid.id);
    await expect(charge('tienda', key)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await wallet().merchants.findCharge(MARTA, key, 'tienda')).toBeNull();
    expect(await wallet().merchants.findCharge(MARTA, key, 'comida')).toMatchObject({
      id: paid.id,
    });
    expect(await balance(MARTA)).toBe(8000);
  });

  test('un cobro ya devuelto no vale para otro pedido', async () => {
    await topup(MARTA, 10_000);
    const key = uuidv7();
    const { id } = await charge('comida', key);
    await wallet().merchants.refund(MARTA, {
      movementId: id,
      amountCents: 500,
      idempotencyKey: uuidv7(),
    });
    await expect(charge('comida', key)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('un pago hecho antes con la misma clave no salda una petición', async () => {
    await topup(LAIA, 5000);
    const { id } = await wallet().requests.create(MARTA, {
      from: LAIA,
      amountCents: 1000,
      concept: 'Cena del viernes',
    });
    const key = uuidv7();
    await pay(LAIA, MARTA, 1000, key);
    await expect(wallet().requests.pay(LAIA, id, { idempotencyKey: key })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await wallet().requests.list(LAIA)).requests[0]).toMatchObject({
      status: 'pendiente',
    });
    await wallet().requests.pay(LAIA, id, { idempotencyKey: uuidv7() });
    expect(await balance(MARTA)).toBe(2000);
  });

  test('con otro concepto o con otro IBAN no es un reintento', async () => {
    wallet().ctx.exteriorWaitDays = 0;
    await topup(MARTA, 5000);
    const key = uuidv7();
    await pay(MARTA, LAIA, 100, key);
    await expect(
      wallet().payments.pay(MARTA, {
        to: LAIA,
        amountCents: 100,
        concept: 'Otra cosa',
        idempotencyKey: key,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const transferKey = uuidv7();
    const sent = await sepa({ idempotencyKey: transferKey });
    expect((await sepa({ idempotencyKey: transferKey })).id).toBe(sent.id);
    await expect(
      sepa({ idempotencyKey: transferKey, iban: sandboxIban('0000000078') }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await balance(MARTA)).toBe(4800);
  });

  test('la base de datos no admite un asiento sin sus dos apuntes', async () => {
    const { id } = await topup(MARTA, 100);
    await expect(
      env.client.query(
        `insert into wallet.transfers select gen_random_uuid(), kind, initiator_id,
           gen_random_uuid(), debit_account_id, credit_account_id, amount_cents, concept, source,
           provider_ref, created_at, card_id, refund_of, origin from wallet.transfers where id = $1`,
        [id],
      ),
    ).rejects.toThrow('no son los suyos');
    expect(await ledgerTotal()).toBe(0);
  });
});

describe('Regla de fraude en todos los caminos (BAN-32)', () => {
  beforeEach(async () => {
    await openPeople();
    await topup(MARTA, 10_000);
    wallet().ctx.exteriorWaitDays = 0;
  });
  const held = { code: 'PAYMENTS_HELD' };

  test('los IBAN cuentan como destinos nuevos, y dentro de LUMEN son la misma persona', async () => {
    await sepa();
    await pay(MARTA, PEOPLE[0]!.id, 100);
    await sepa({ iban: await ibanOf(PEOPLE[0]!.id) });
    await pay(MARTA, PEOPLE[1]!.id, 100);
    await expect(sepa({ iban: sandboxIban('0000000079') })).rejects.toMatchObject(held);
    expect((await wallet().fraud.state(MARTA)).heldUntil).toBeTruthy();
  });

  test('enviados a la vez tampoco se cuela el cuarto', async () => {
    const results = await Promise.allSettled(PEOPLE.map(({ id }) => pay(MARTA, id, 100)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(await balance(MARTA)).toBe(9700);
  });

  test('programar pagos a destinos nuevos cuenta igual que pagarles', async () => {
    const plan = (to: string) =>
      wallet().scheduled.create(MARTA, {
        to,
        amountCents: 100,
        concept: '',
        every: 'una-vez',
        startsOn: day(1),
      });
    for (const { id } of PEOPLE.slice(0, 3)) await plan(id);
    await expect(plan(PEOPLE[3]!.id)).rejects.toMatchObject(held);
    // Lo ya programado, a su hora, no vuelve a hacer saltar la regla.
    await wallet().fraud.release(MARTA);
    later(DAY);
    expect(await wallet().scheduled.runDue()).toBe(3);
    await pay(MARTA, LAIA, 100);
  });

  test('con los envíos parados el cajero no da dinero, y repetir un envío ya hecho sí responde', async () => {
    const card = await wallet().cards.orderPhysical(MARTA, {
      nameOnCard: 'Marta Soler',
      address: 'Carrer Major 1',
    });
    await wallet().cards.activate(MARTA, card.id);
    const key = uuidv7();
    const sent = await sepa({ idempotencyKey: key });
    await wallet().fraud.hold(MARTA);
    const buy = (channel: 'cajero' | 'contactless') =>
      wallet().cards.purchase(MARTA, card.id, {
        amountCents: 100,
        merchant: 'Banco',
        channel,
        abroad: false,
        category: null,
        idempotencyKey: uuidv7(),
      });
    await expect(buy('cajero')).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    expect(await buy('contactless')).toMatchObject({ amountCents: -100 });
    expect((await sepa({ idempotencyKey: key })).id).toBe(sent.id);
  });
});

describe('Transferencias dentro de LUMEN (BAN-10)', () => {
  beforeEach(() => topup(MARTA, 10_000));

  test('un bloqueo, una cuenta inactiva o una cerrada no reciben nada por el IBAN', async () => {
    const iban = await ibanOf(LAIA);
    env.identity.block(LAIA, MARTA);
    // Los primeros días responde como cualquier IBAN de fuera: no delata que es de alguien de LUMEN.
    const check = (to: string) =>
      wallet().sepa.check(MARTA, { iban: to, beneficiary: 'Fontanería Pons' });
    const outside = sandboxIban('0000000077');
    await expect(sepa({ iban })).rejects.toMatchObject({ code: 'TRANSFER_WAIT' });
    expect(await check(iban)).toEqual(await check(outside));
    later(8 * DAY);
    expect(await check(iban)).toEqual(await check(outside));
    await expect(sepa({ iban })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    env.identity.blocks.clear();
    env.identity.remove(LAIA);
    await expect(sepa({ iban })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(pay(MARTA, LAIA, 100)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    env.identity.add(LAIA, 'laiagiro');
    await wallet().purgeAccount(LAIA);
    await expect(sepa({ iban })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await balance(MARTA)).toBe(10_000);
  });

  test('sin verificar no se transfiere', async () => {
    env.identity.add(MARTA, 'martasoler', false);
    await expect(sepa({ iban: await ibanOf(LAIA) })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('quien envía no descubre de quién es el IBAN; quien recibe ve quién y el concepto', async () => {
    const sent = await sepa({ iban: await ibanOf(LAIA) });
    expect(sent).toMatchObject({ counterparty: null, concept: 'Fontanería Pons' });
    expect(await wallet().movements.get(LAIA, sent.id)).toMatchObject({
      counterparty: { username: 'martasoler' },
      concept: 'Factura 12',
    });
    expect(await wallet().center.notices!(viewer(LAIA))).toMatchObject([
      { kind: 'banco.income', ref: sent.id },
    ]);
  });

  test('el nombre del beneficiario y el de la hucha no quedan en el libro', async () => {
    await sepa({ iban: await ibanOf(LAIA) });
    const pot = await wallet().pots.create(MARTA, { name: 'Boda', goalCents: null });
    await wallet().pots.move(MARTA, pot.id, { amountCents: 100, idempotencyKey: uuidv7() }, 'in');
    const { movements } = await wallet().movements.list(MARTA, { filter: 'todo' });
    expect(movements.map((m) => m.concept)).toEqual(['Boda', 'Fontanería Pons', '']);
    const { rows } = await env.client.query('select 1 from wallet.transfers where concept <> $1', [
      '',
    ]);
    expect(rows).toEqual([]);
  });
});

describe('Tarjetas sin atajos (BAN-05, BAN-06)', () => {
  const buy = (cardId: string, amountCents: number, idempotencyKey = uuidv7()) =>
    wallet().cards.purchase(MARTA, cardId, {
      amountCents,
      merchant: 'Llibreria',
      channel: 'online',
      abroad: false,
      category: null,
      idempotencyKey,
    });

  test('una desechable gastada no vuelve a la vida ni se paga dos veces con el mismo intento', async () => {
    await topup(MARTA, 5000);
    const card = await wallet().cards.create(MARTA, { kind: 'desechable' });
    const key = uuidv7();
    const [first, retry] = await Promise.all([buy(card.id, 100, key), buy(card.id, 100, key)]);
    expect(first.id).toBe(retry.id);
    await expect(wallet().cards.update(MARTA, card.id, { frozen: false })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(buy(card.id, 100)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    expect(await balance(MARTA)).toBe(4900);
  });

  test('una virtual a la vez aunque se pidan dos, y cancelarla no estrena límite', async () => {
    await topup(MARTA, 300_000);
    const make = () => wallet().cards.create(MARTA, { kind: 'virtual' });
    const made = await Promise.allSettled([make(), make()]);
    expect(made.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [card] = (await wallet().cards.list(MARTA)).cards;
    await buy(card!.id, 100_000);
    await wallet().cards.cancel(MARTA, card!.id);
    const next = await make();
    expect(next.spentThisMonthCents).toBe(100_000);
    await expect(buy(next.id, 60_000)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
  });

  test('la caducidad sale del mes de España, no del de UTC (R9A-06)', async () => {
    env.clock.offsetMs = Date.parse('2027-01-01T00:30:00+01:00') - Date.now();
    expect((await wallet().cards.create(LAIA, { kind: 'virtual' })).expiry).toBe('01/31');
  });

  test('una tarjeta caducada no paga y un cambio vacío no hace nada', async () => {
    await topup(MARTA, 5000);
    const card = await wallet().cards.create(MARTA, { kind: 'virtual' });
    expect(await wallet().cards.update(MARTA, card.id, {})).toEqual(card);
    later(4 * 366 * DAY + 31 * DAY);
    await expect(buy(card.id, 100)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
  });

  test('bloquear un comercio vale para el mismo nombre escrito de otra forma', async () => {
    expect(nameKey(' ＣＩＮＥ\u200b  Plús ')).toBe('cine plus');
    await topup(MARTA, 5000);
    const card = await wallet().cards.create(MARTA, { kind: 'virtual' });
    await wallet().merchantBlocks.block(MARTA, 'LLIBRERÍA');
    await expect(buy(card.id, 100)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    await wallet().merchantBlocks.unblock(MARTA, 'llibreria');
    await expect(buy(card.id, 100)).resolves.toBeTruthy();
  });
});

describe('Pagos programados que fallan (BAN-40)', () => {
  const plan = (every: 'una-vez' | 'mensual', startsOn = day(1)) =>
    wallet().scheduled.create(MARTA, {
      to: LAIA,
      amountCents: 1000,
      concept: 'Alquiler',
      every,
      startsOn,
    });

  test('el del día 31 vuelve al 31 y, tras una parada larga, no se cobran varios seguidos', async () => {
    await topup(MARTA, 10_000);
    // Se programa un mes que tenga 31 y se salta más de tres meses.
    let start = day(1);
    while (!start.endsWith('-31')) start = addDays(start, 1);
    const { id } = await plan('mensual', start);
    later(Date.parse(start) - env.clock.now().getTime() + 100 * DAY);
    expect(await wallet().scheduled.runDue()).toBe(1);
    expect(await wallet().scheduled.runDue()).toBe(0);
    const [next] = await wallet().scheduled.list(MARTA);
    expect(next!.id).toBe(id);
    expect(next!.nextOn > day(0)).toBe(true);
    expect(addDays(next!.nextOn, 1).endsWith('-01') || next!.nextOn.endsWith('-31')).toBe(true);
  });

  test('uno de una sola vez sin saldo se reintenta y, si no llega, avisa y se queda a la vista', async () => {
    const { id } = await plan('una-vez');
    later(DAY);
    expect(await wallet().scheduled.runDue()).toBe(0);
    expect(await wallet().center.notices!(viewer(MARTA))).toMatchObject([
      { kind: 'banco.scheduledFailed', ref: id, detail: '1000' },
    ]);
    await topup(MARTA, 1000);
    expect(await wallet().scheduled.runDue()).toBe(1);
    expect(await wallet().scheduled.list(MARTA)).toEqual([]);

    const lost = await plan('una-vez');
    later(3 * DAY);
    expect(await wallet().scheduled.runDue()).toBe(0);
    expect(await wallet().scheduled.runDue()).toBe(0);
    expect(await wallet().scheduled.list(MARTA)).toMatchObject([{ id: lost.id, lastFailed: true }]);
    await wallet().scheduled.cancel(MARTA, lost.id);
    expect(await wallet().scheduled.list(MARTA)).toEqual([]);
  });

  test('un fallo nuestro con uno no deja a los demás sin cobrar', async () => {
    await topup(MARTA, 5000);
    await plan('una-vez');
    await plan('una-vez');
    later(DAY);
    const { bank } = wallet().ctx;
    const spy = jest.spyOn(bank, 'transfer').mockRejectedValueOnce(new Error('sin red'));
    await expect(wallet().scheduled.runDue()).rejects.toThrow('Pagos programados');
    spy.mockRestore();
    expect(await balance(LAIA)).toBe(1000);
    expect(await wallet().scheduled.runDue()).toBe(1);
    expect(await balance(LAIA)).toBe(2000);
  });
});

describe('Resumen, cashback y calendario de España', () => {
  test('una devolución resta del gasto y no cuenta como ingreso', async () => {
    await topup(MARTA, 10_000);
    const { id } = await charge('comida');
    const refund = (amountCents: number) =>
      wallet().merchants.refund(MARTA, {
        movementId: id,
        amountCents,
        idempotencyKey: uuidv7(),
      });
    await refund(500);
    const month = monthOf(env.clock.now());
    expect(await wallet().insights.summary(MARTA, month)).toMatchObject({
      spentCents: 1500,
      receivedCents: 10_000,
      byKind: [{ kind: 'compra', cents: 1500 }],
    });
    // Devuelto en otro mes: ahí sí es dinero que entra.
    later(40 * DAY);
    await refund(1500);
    expect(await wallet().insights.summary(MARTA, monthOf(env.clock.now()))).toMatchObject({
      spentCents: 0,
      receivedCents: 1500,
      byKind: [],
    });
  });

  test('lo comprado en la Tienda no da cashback hasta que ya no se puede devolver', async () => {
    await topup(MARTA, 10_000);
    await charge('tienda');
    await charge('comida');
    later(4 * DAY);
    expect((await wallet().cashback.summary(MARTA)).pendingCents).toBe(20);
    later(57 * DAY);
    expect((await wallet().cashback.summary(MARTA)).pendingCents).toBe(40);
    const key = uuidv7();
    const [first, retry] = await Promise.all([
      wallet().cashback.claim(MARTA, key),
      wallet().cashback.claim(MARTA, key),
    ]);
    expect(first.id).toBe(retry.id);
    const { id } = await wallet().movements.get(MARTA, first.id);
    expect(id).toBe(first.id);
  });

  test('los días y los meses empiezan a medianoche en España, con el cambio de hora', () => {
    expect(dayOf(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(startOfDay('2027-01-01').toISOString()).toBe('2026-12-31T23:00:00.000Z');
    expect(startOfDay('2027-07-01').toISOString()).toBe('2027-06-30T22:00:00.000Z');
    // Marzo y octubre tienen un día de 23 y otro de 25 horas.
    expect(monthRange('2027-03')).toEqual({
      from: new Date('2027-02-28T23:00:00Z'),
      to: new Date('2027-03-31T22:00:00Z'),
    });
    expect(monthRange('2027-12').to.toISOString()).toBe('2027-12-31T23:00:00.000Z');
    const at = new Date(1_800_000_000_000);
    expect(idFrom(at) <= uuidv7(at.getTime())).toBe(true);
    expect(idFrom(new Date(at.getTime() + 1)) > uuidv7(at.getTime())).toBe(true);
  });

  test('una suscripción que ya no se cobra deja de contar', () => {
    const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
    const charges = ['2027-02-01', '2027-01-02'].map((iso) => ({
      merchant: 'Cinema Plus',
      amountCents: 999,
      at: at(iso),
    }));
    expect(detectSubscriptions(charges, at('2027-03-05'))).toHaveLength(1);
    expect(detectSubscriptions(charges, at('2027-04-01'))).toEqual([]);
  });
});

describe('Peticiones, recibos, nómina y baja', () => {
  test('nadie llena de peticiones la bandeja de otra persona, tampoco dividiendo gastos', async () => {
    const ask = () =>
      wallet().requests.create(MARTA, { from: LAIA, amountCents: 100, concept: 'Hola' });
    for (let i = 0; i < PENDING_REQUESTS_MAX; i++) await ask();
    await expect(ask()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(
      wallet().splits.create(MARTA, { totalCents: 1000, concept: 'Cena', people: [LAIA] }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    const [last] = (await wallet().requests.list(LAIA)).requests;
    await wallet().requests.decline(LAIA, last!.id);
    await expect(ask()).resolves.toBeTruthy();
  });

  test('una empresa sin permiso no cobra cambiando cómo se escribe', async () => {
    await topup(MARTA, 5000);
    const collect = (creditor: string) =>
      wallet().debits.collect(MARTA, { creditor, amountCents: 100, idempotencyKey: uuidv7() });
    await collect('Gimnasio Sol');
    const [mandate] = (await wallet().debits.list(MARTA)).mandates;
    await wallet().debits.setAllowed(MARTA, mandate!.id, false);
    await expect(collect('GIMNASIO  sol')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('una nómina se paga aunque haya bloqueo, y como mucho el tope por operación', async () => {
    await topup(LAIA, 5000);
    env.identity.block(MARTA, LAIA);
    const payroll = (amountCents: number) =>
      wallet().payments.payroll(
        LAIA,
        { to: MARTA, amountCents, concept: 'Turno', idempotencyKey: uuidv7() },
        'contrato:1',
      );
    expect(await payroll(5000)).toMatchObject({ kind: 'nomina' });
    await expect(payroll(1_000_001)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('los turnos tienen su propio tope en 24 horas, aparte del de los envíos', async () => {
    for (let i = 0; i < 2; i += 1) await topup(LAIA, 1_000_000);
    const payroll = (amountCents: number) =>
      wallet().payments.payroll(
        LAIA,
        { to: MARTA, amountCents, concept: 'Turno', idempotencyKey: uuidv7() },
        `contrato:${uuidv7()}`,
      );
    await payroll(600_000);
    await expect(payroll(400_001)).rejects.toMatchObject({ code: 'PAYROLL_LIMIT' });
    await payroll(400_000);
    later(24 * 60 * MINUTE + 1);
    await payroll(400_001);
  });

  test('una medida no quita la deuda: el turno se paga, y otro pago no', async () => {
    await topup(LAIA, 5000);
    const payment = { to: MARTA, amountCents: 2000, concept: 'Turno', idempotencyKey: uuidv7() };
    for (const measure of [env.identity.restricted, env.identity.closed]) {
      measure.add(LAIA);
      const key = uuidv7();
      await expect(
        wallet().payments.payroll(LAIA, { ...payment, idempotencyKey: key }, `contrato:${key}`),
      ).resolves.toMatchObject({ kind: 'nomina', amountCents: -2000 });
      await expect(
        wallet().payments.pay(LAIA, { ...payment, idempotencyKey: uuidv7() }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      measure.delete(LAIA);
    }
  });

  test('un turno se paga una vez aunque lo paguen dos personas del equipo (R4A-02)', async () => {
    env.identity.add(PEOPLE[0]!.id, PEOPLE[0]!.username);
    await wallet().accounts.open(PEOPLE[0]!.id, OPENING);
    await topup(LAIA, 5000);
    await topup(PEOPLE[0]!.id, 5000);
    const key = uuidv7();
    const payroll = (payer: string, origin = 'contrato:1') =>
      wallet().payments.payroll(
        payer,
        { to: MARTA, amountCents: 1000, concept: 'Turno', idempotencyKey: key },
        origin,
      );
    const [first, second] = await Promise.all([payroll(LAIA), payroll(PEOPLE[0]!.id)]);
    expect(second.id).toBe(first.id);
    expect(await balance(MARTA)).toBe(1000);
    // Otro turno es otro pago.
    await payroll(PEOPLE[0]!.id, 'contrato:2');
    expect(await balance(MARTA)).toBe(2000);
  });

  test('la conciliación dice si el libro no suma cero o alguien está en negativo (R4A-07)', async () => {
    await topup(MARTA, 10_000);
    await charge('comida');
    expect(await wallet().ledger.audit()).toEqual({
      sumCents: 0,
      overdrawn: 0,
      merchantCents: 2000,
    });
    // La base no deja descuadrar un asiento: se quita ese freno para imitar una avería.
    await env.client.exec('alter table wallet.entries disable trigger entries_balanced');
    await env.client.query(
      `insert into wallet.entries (transfer_id, account_id, amount_cents, created_at)
       select transfer_id, $1, -9000, created_at from wallet.entries where amount_cents = -2000`,
      [(await wallet().accounts.require(LAIA)).id],
    );
    expect(await wallet().ledger.audit()).toMatchObject({ sumCents: -9000, overdrawn: 1 });
  });

  test('un pago que llega mientras se cierra la cuenta no deja dinero dentro', async () => {
    await topup(MARTA, 5000);
    const [paid, closed] = await Promise.allSettled([
      pay(MARTA, LAIA, 100),
      wallet().purgeAccount(LAIA),
    ]);
    expect([paid.status, closed.status].filter((s) => s === 'fulfilled')).toHaveLength(1);
    expect(await ledgerTotal()).toBe(0);
  });

  test('la copia de los datos lo lleva todo y la baja borra lo que escribió la persona', async () => {
    await topup(MARTA, 100);
    await sepa({ iban: await ibanOf(LAIA) });
    await wallet().requests.create(MARTA, { from: LAIA, amountCents: 100, concept: 'Secreto' });
    await wallet().scheduled.create(MARTA, {
      to: LAIA,
      amountCents: 100,
      concept: 'Secreto',
      every: 'mensual',
      startsOn: day(1),
    });
    const pot = await wallet().pots.create(MARTA, { name: 'Secreto', goalCents: null });
    await wallet().pots.close(MARTA, pot.id);
    await wallet().merchantBlocks.block(MARTA, 'Casino');
    await wallet().insights.setBudget(MARTA, 5000);
    expect(await wallet().exportAccount(MARTA)).toMatchObject({
      movements: [{ kind: 'transferencia' }, { kind: 'recarga' }],
      bankTransfers: [{ beneficiary: 'Fontanería Pons', concept: 'Factura 12' }],
      requests: [{ concept: 'Secreto' }],
      scheduledPayments: [{ concept: 'Secreto' }],
      pots: [{ name: 'Secreto', closedAt: expect.any(String) }],
      blockedMerchants: [{ merchant: 'Casino' }],
      budget: [{ limitCents: 5000 }],
    });
    expect(await wallet().exportAccount(JORDI)).toBeNull();
    await wallet().purgeAccount(MARTA);
    await wallet().purgeAccount(MARTA);
    const { rows } = await env.client.query(
      `select concept from wallet.requests where concept <> ''
       union all select concept from wallet.scheduled_payments where concept <> ''`,
    );
    expect(rows).toEqual([]);
    expect(await wallet().exportAccount(MARTA)).toBeNull();
    // Si la baja se corta en otro pilar, la persona puede volver a abrir su cuenta.
    expect(await wallet().accounts.open(MARTA, OPENING)).toMatchObject({ balanceCents: 0 });
    await expect(wallet().accounts.open(MARTA, OPENING)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
});
