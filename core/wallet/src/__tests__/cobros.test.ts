import { uuidv7 } from '@lumen/crypto';
import {
  balance,
  LAIA,
  later,
  ledgerTotal,
  MARTA,
  MINUTE,
  NADIE,
  pay,
  topup,
  wallet,
  useWallet,
} from './support';

useWallet();

describe('Cobros de los pilares (BAN-38)', () => {
  const charge = (amountCents: number, idempotencyKey = uuidv7(), owner = MARTA) =>
    wallet().merchants.charge(
      owner,
      { amountCents, merchant: 'Can Segre', idempotencyKey },
      'comida',
    );
  const refund = (movementId: string, amountCents: number, key = uuidv7(), owner = MARTA) =>
    wallet().merchants.refund(owner, { movementId, amountCents, idempotencyKey: key });

  test('un cobro sale del saldo una sola vez y aparece con el nombre del comercio', async () => {
    await topup(MARTA, 5000);
    const key = uuidv7();
    const paid = await charge(3940, key);
    expect((await charge(3940, key)).id).toBe(paid.id);
    expect(paid).toMatchObject({ kind: 'compra', amountCents: -3940, concept: 'Can Segre' });
    expect(await balance(MARTA)).toBe(1060);
    await expect(charge(2000)).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    await expect(charge(100, uuidv7(), NADIE)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await ledgerTotal()).toBe(0);
  });

  test('lo cobrado se liquida al comercio una sola vez y nunca más de lo que hay por liquidar (COM-29)', async () => {
    await topup(MARTA, 5000);
    await topup(LAIA, 100);
    await charge(3000);
    const payout = (amountCents: number, idempotencyKey = uuidv7(), owner = LAIA) =>
      wallet().merchants.payout(owner, { amountCents, merchant: 'Can Segre', idempotencyKey });
    await expect(payout(3001)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(payout(100, uuidv7(), NADIE)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const key = uuidv7();
    const paid = await payout(2700, key);
    expect((await payout(2700, key)).id).toBe(paid.id);
    expect(paid).toMatchObject({ kind: 'liquidacion', amountCents: 2700, concept: 'Can Segre' });
    expect(await balance(LAIA)).toBe(2800);
    await expect(payout(301)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await ledgerTotal()).toBe(0);
  });

  test('se devuelve entero o por partes, pero nunca más de lo cobrado ni lo de otra persona', async () => {
    await topup(MARTA, 5000);
    await topup(LAIA, 5000);
    const paid = await charge(3940);
    const key = uuidv7();
    const back = await refund(paid.id, 190, key);
    expect(back).toMatchObject({ kind: 'reembolso', amountCents: 190, concept: 'Can Segre' });
    expect((await refund(paid.id, 190, key)).id).toBe(back.id);
    await expect(refund(paid.id, 3751)).rejects.toMatchObject({ code: 'CONFLICT' });
    await refund(paid.id, 3750);
    expect(await balance(MARTA)).toBe(5000);
    await expect(refund(paid.id, 1)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(refund(paid.id, 100, uuidv7(), LAIA)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const other = await pay(MARTA, LAIA, 100);
    await expect(refund(other.id, 100)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await ledgerTotal()).toBe(0);
  });
});

describe('Suscripciones, reclamaciones, nómina y cashback (BAN-08, BAN-33, BAN-18, BAN-21)', () => {
  const DAY = 24 * 60 * MINUTE;
  const card = async () => (await wallet().cards.create(MARTA, { kind: 'virtual' })).id;
  const buy = (cardId: string, merchant: string, amountCents: number, owner = MARTA) =>
    wallet().cards.purchase(owner, cardId, {
      amountCents,
      merchant,
      channel: 'online',
      abroad: false,
      category: null,
      idempotencyKey: uuidv7(),
    });

  test('detecta el cargo que se repite cada mes, su coste al año y si está bloqueado', async () => {
    await topup(MARTA, 10_000);
    const cardId = await card();
    await buy(cardId, 'Cinema Plus', 899);
    await buy(cardId, 'Forn de pa', 320);
    // El pan se compra a los doce días: mismo importe, pero sin ritmo de suscripción.
    later(12 * DAY);
    await buy(cardId, 'Forn de pa', 320);
    later(18 * DAY);
    await buy(cardId, 'Cinema Plus', 899);
    const { subscriptions, yearlyCents } = await wallet().subscriptions.list(MARTA);
    expect(subscriptions).toMatchObject([
      { merchant: 'Cinema Plus', amountCents: 899, every: 'mensual', blocked: false },
    ]);
    expect(yearlyCents).toBe(899 * 12);
    await wallet().merchantBlocks.block(MARTA, 'cinema plus');
    expect(await wallet().subscriptions.list(MARTA)).toMatchObject({
      subscriptions: [{ blocked: true }],
      yearlyCents: 0,
    });
    expect((await wallet().subscriptions.list(LAIA)).subscriptions).toEqual([]);
  });

  test('un cargo de tarjeta se reclama una vez, solo por su titular y dentro de plazo', async () => {
    await topup(MARTA, 5000);
    const cardId = await card();
    const charge = await buy(cardId, 'Tienda Rara', 1500);
    const sent = await pay(MARTA, LAIA, 100);
    const claim = { reason: 'no-reconozco', details: 'No he comprado ahí.' } as const;
    await expect(wallet().disputes.open(LAIA, charge.id, claim)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(wallet().disputes.open(MARTA, sent.id, claim)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const opened = await wallet().disputes.open(MARTA, charge.id, claim);
    expect(opened).toMatchObject({ merchant: 'Tienda Rara', amountCents: 1500, status: 'abierta' });
    expect((await wallet().disputes.open(MARTA, charge.id, claim)).id).toBe(opened.id);
    expect(await wallet().disputes.list(MARTA)).toHaveLength(1);
    // Con otro motivo no se da por enviada una reclamación que no se ha apuntado.
    await expect(
      wallet().disputes.open(MARTA, charge.id, { reason: 'duplicado', details: '' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const old = await buy(cardId, 'Tienda Vieja', 500);
    later(121 * DAY);
    await expect(wallet().disputes.open(MARTA, old.id, claim)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('la nómina es un pago que consta como nómina en las dos cuentas', async () => {
    await topup(LAIA, 6000);
    const paid = await wallet().payments.payroll(
      LAIA,
      {
        to: MARTA,
        amountCents: 5500,
        concept: 'Refuerzo de barra',
        idempotencyKey: uuidv7(),
      },
      'contrato:1',
    );
    expect(paid).toMatchObject({ kind: 'nomina', amountCents: -5500 });
    const { movements } = await wallet().movements.list(MARTA, { filter: 'ingresos' });
    expect(movements[0]).toMatchObject({ kind: 'nomina', amountCents: 5500 });
  });

  test('el cashback es el 1 % de lo cobrado y no devuelto, tras el plazo, y se abona una vez', async () => {
    const charge = (amountCents: number) =>
      wallet().merchants.charge(
        MARTA,
        {
          amountCents,
          merchant: 'Can Segre',
          idempotencyKey: uuidv7(),
        },
        'comida',
      );
    await topup(MARTA, 10_000);
    const first = await charge(4000);
    await charge(2050);
    await wallet().merchants.refund(MARTA, {
      movementId: first.id,
      amountCents: 1000,
      idempotencyKey: uuidv7(),
    });
    expect(await wallet().cashback.summary(MARTA)).toEqual({ pendingCents: 0, earnedCents: 0 });
    await expect(wallet().cashback.claim(MARTA, uuidv7())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    later(73 * 60 * MINUTE);
    expect(await wallet().cashback.summary(MARTA)).toEqual({ pendingCents: 50, earnedCents: 0 });
    const key = uuidv7();
    const before = await balance(MARTA);
    const credited = await wallet().cashback.claim(MARTA, key);
    expect(credited).toMatchObject({ kind: 'cashback', amountCents: 50 });
    expect((await wallet().cashback.claim(MARTA, key)).id).toBe(credited.id);
    await expect(wallet().cashback.claim(MARTA, uuidv7())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await balance(MARTA)).toBe(before! + 50);
    expect(await wallet().cashback.summary(MARTA)).toEqual({ pendingCents: 0, earnedCents: 50 });
    expect(await ledgerTotal()).toBe(0);
  });
});

describe('Recibos domiciliados (BAN-39)', () => {
  const bill = (ownerId: string, amountCents: number, creditor = 'Aigües de Lleida') =>
    wallet().debits.collect(ownerId, { creditor, amountCents, idempotencyKey: uuidv7() });

  beforeEach(() => topup(MARTA, 10_000));

  test('un recibo sale del saldo, deja el permiso a la vista y se devuelve una sola vez', async () => {
    const charged = await bill(MARTA, 3200);
    expect(charged).toMatchObject({ kind: 'recibo', amountCents: -3200 });
    expect(await balance(MARTA)).toBe(6800);
    const before = await wallet().debits.list(MARTA);
    expect(before.mandates).toMatchObject([{ creditor: 'Aigües de Lleida', allowed: true }]);
    expect(before.debits).toMatchObject([{ id: charged.id, returned: false, returnable: true }]);

    const key = uuidv7();
    const back = await wallet().debits.giveBack(MARTA, charged.id, key);
    expect(back).toMatchObject({ kind: 'reembolso', amountCents: 3200 });
    // Repetir la misma operación no devuelve dos veces; otra devolución del mismo recibo, tampoco.
    await wallet().debits.giveBack(MARTA, charged.id, key);
    // Pedirlo otra vez, aunque la app haya cambiado de clave, dice que ya está hecho.
    expect((await wallet().debits.giveBack(MARTA, charged.id, uuidv7())).id).toBe(back.id);
    expect(await balance(MARTA)).toBe(10_000);
    expect((await wallet().debits.list(MARTA)).debits).toMatchObject([
      { returned: true, returnable: false },
    ]);
    expect(await ledgerTotal()).toBe(0);
  });

  test('sin permiso la empresa no cobra, y solo quien lo dio puede cambiarlo', async () => {
    await bill(MARTA, 1000);
    const [permit] = (await wallet().debits.list(MARTA)).mandates;
    await expect(wallet().debits.setAllowed(LAIA, permit!.id, false)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await wallet().debits.setAllowed(MARTA, permit!.id, false);
    await expect(bill(MARTA, 1000)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // Otra empresa sigue pudiendo cobrar, y al devolver el permiso la primera también.
    await bill(MARTA, 500, 'Llum del Segre');
    await wallet().debits.setAllowed(MARTA, permit!.id, true);
    await bill(MARTA, 1000);
    expect(await balance(MARTA)).toBe(7500);
  });

  test('un recibo ajeno o fuera de plazo no se devuelve, ni se cobra sin saldo', async () => {
    const charged = await bill(MARTA, 1000);
    await expect(wallet().debits.giveBack(LAIA, charged.id, uuidv7())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    later(57 * 24 * 60 * MINUTE);
    await expect(wallet().debits.giveBack(MARTA, charged.id, uuidv7())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(bill(MARTA, 50_000)).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(await balance(MARTA)).toBe(9000);
  });
});
