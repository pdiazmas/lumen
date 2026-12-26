import { uuidv7 } from '@lumen/crypto';
import { addDays, dayOf } from '../calendar';
import { sandboxIban } from '../index';
import { nextRun } from '../scheduled';
import {
  balance,
  env,
  JORDI,
  LAIA,
  later,
  ledgerTotal,
  MARTA,
  MINUTE,
  NADIE,
  OPENING,
  pay,
  topup,
  viewer,
  wallet,
  useWallet,
} from './support';

useWallet();

describe('Transferencias a un IBAN (BAN-10)', () => {
  const OUTSIDE = sandboxIban('1234567890');
  const send = (change: Record<string, unknown> = {}) =>
    wallet().sepa.send(MARTA, {
      iban: OUTSIDE,
      beneficiary: 'Comunidad de vecinos',
      amountCents: 4_000,
      concept: 'Derrama de diciembre',
      instant: true,
      idempotencyKey: uuidv7(),
      ...change,
    });
  const WEEK = 7 * 24 * 60 * MINUTE;

  test('una cuenta recién abierta aún no transfiere a otros bancos, sí a cuentas de LUMEN (SEG-72)', async () => {
    await topup(MARTA, 10_000);
    await expect(send()).rejects.toMatchObject({ code: 'TRANSFER_WAIT' });
    const laia = (await wallet().accounts.status(LAIA)).account!;
    await send({ iban: laia.iban, beneficiary: 'Laia Giró' });
    later(WEEK);
    await send();
    expect(await balance(MARTA)).toBe(2_000);
  });

  test('sale del saldo una sola vez, con el beneficiario como texto, y el libro cuadra', async () => {
    later(WEEK);
    await topup(MARTA, 10_000);
    const idempotencyKey = uuidv7();
    const sent = await send({ idempotencyKey });
    expect(sent).toMatchObject({
      kind: 'transferencia',
      amountCents: -4_000,
      concept: 'Comunidad de vecinos',
      counterparty: null,
    });
    expect((await send({ idempotencyKey })).id).toBe(sent.id);
    expect(await balance(MARTA)).toBe(6_000);
    expect(await ledgerTotal()).toBe(0);
    await send({ beneficiary: 'Casero', iban: sandboxIban('0000000042') });
    await send({ amountCents: 100 });
    expect(await wallet().sepa.beneficiaries(MARTA)).toEqual([
      { iban: OUTSIDE, name: 'Comunidad de vecinos' },
      { iban: sandboxIban('0000000042'), name: 'Casero' },
    ]);
    expect(await wallet().sepa.beneficiaries(LAIA)).toEqual([]);
  });

  test('a un IBAN de LUMEN el dinero entra en esa cuenta', async () => {
    await topup(MARTA, 10_000);
    const laia = (await wallet().accounts.status(LAIA)).account!;
    await send({ iban: laia.iban, beneficiary: 'Laia Giró' });
    expect(await balance(LAIA)).toBe(4_000);
    const [received] = (await wallet().movements.list(LAIA, { filter: 'ingresos' })).movements;
    expect(received).toMatchObject({ kind: 'transferencia', amountCents: 4_000 });
    expect(received!.counterparty?.username).toBe('martasoler');
  });

  test('no se envía a la propia cuenta ni sin saldo', async () => {
    const mine = (await wallet().accounts.status(MARTA)).account!;
    await expect(send({ iban: mine.iban })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    later(WEEK);
    await expect(send()).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(await ledgerTotal()).toBe(0);
  });
});

describe('Pagos programados (BAN-40)', () => {
  const DAY = 24 * 60 * MINUTE;
  const day = (offsetDays: number) => addDays(dayOf(env.clock.now()), offsetDays);
  const schedule = (every: 'una-vez' | 'semanal' | 'mensual', startsOn = day(1), to = LAIA) =>
    wallet().scheduled.create(MARTA, {
      to,
      amountCents: 1000,
      concept: 'Alquiler',
      every,
      startsOn,
    });

  test('las fechas siguientes: una semana después o el mismo día del mes siguiente', () => {
    expect(nextRun('una-vez', '2027-01-31', 31)).toBeNull();
    expect(nextRun('semanal', '2027-01-28', 28)).toBe('2027-02-04');
    expect(nextRun('mensual', '2027-01-31', 31)).toBe('2027-02-28');
    expect(nextRun('mensual', '2027-12-15', 15)).toBe('2028-01-15');
  });

  test('tras semanas sin servidor se paga una vez, no una por cada fecha pasada (DOR-05)', async () => {
    await topup(MARTA, 9000);
    await schedule('semanal');
    later(22 * DAY);
    expect(await wallet().scheduled.runDue()).toBe(1);
    expect(await wallet().scheduled.runDue()).toBe(0);
    const [left] = await wallet().scheduled.list(MARTA);
    expect(left!.nextOn > day(0)).toBe(true);
  });

  test('una cuenta cerrada por moderación no recibe dinero, tampoco de un pago ya programado', async () => {
    await topup(MARTA, 5000);
    const monthly = await schedule('mensual');
    env.identity.closed.add(LAIA);
    await expect(schedule('una-vez')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    later(DAY);
    expect(await wallet().scheduled.runDue()).toBe(0);
    expect(await wallet().scheduled.list(MARTA)).toMatchObject([
      { id: monthly.id, lastFailed: true },
    ]);
    expect(await balance(MARTA)).toBe(5000);
  });

  test('se cobra al llegar el día, una sola vez por fecha, y el periódico sigue', async () => {
    await topup(MARTA, 5000);
    const once = await schedule('una-vez');
    const weekly = await schedule('semanal');
    expect(once).toMatchObject({
      person: { username: 'laiagiro' },
      nextOn: day(1),
      lastFailed: false,
    });
    expect(await wallet().scheduled.runDue()).toBe(0);
    later(DAY);
    expect(await wallet().scheduled.runDue()).toBe(2);
    expect(await wallet().scheduled.runDue()).toBe(0);
    expect(await balance(MARTA)).toBe(3000);
    expect(await balance(LAIA)).toBe(2000);
    expect(await wallet().scheduled.list(MARTA)).toMatchObject([{ id: weekly.id, nextOn: day(7) }]);
    expect(await ledgerTotal()).toBe(0);
  });

  test('sin saldo no se cobra: queda marcado, se reintenta un día y pasa a la fecha siguiente', async () => {
    const monthly = await schedule('mensual');
    later(DAY);
    expect(await wallet().scheduled.runDue()).toBe(0);
    const [left] = await wallet().scheduled.list(MARTA);
    expect(left).toMatchObject({ id: monthly.id, lastFailed: true });
    expect(left!.nextOn).toBe(day(0));
    later(2 * DAY);
    expect(await wallet().scheduled.runDue()).toBe(0);
    const [next] = await wallet().scheduled.list(MARTA);
    expect(next).toMatchObject({ lastFailed: true });
    expect(next!.nextOn > day(0)).toBe(true);
    expect(await balance(LAIA)).toBe(0);
  });

  test('ni fechas pasadas, ni a uno mismo, ni a quien no tiene cuenta; cancelar solo lo propio', async () => {
    await expect(schedule('una-vez', day(0))).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(schedule('una-vez', day(400))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(schedule('una-vez', day(1), MARTA)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(schedule('una-vez', day(1), JORDI)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { id } = await schedule('semanal');
    await wallet().scheduled.cancel(LAIA, id);
    expect(await wallet().scheduled.list(MARTA)).toHaveLength(1);
    await wallet().scheduled.cancel(MARTA, id);
    expect(await wallet().scheduled.list(MARTA)).toEqual([]);
    later(DAY);
    expect(await wallet().scheduled.runDue()).toBe(0);
  });
});

describe('Fraude, llamadas del equipo y avisos de cargos (BAN-32, BAN-31, BAN-34)', () => {
  const PEOPLE = ['a', 'b', 'c', 'd'].map(
    (letter, i) => [`01900000-0000-7000-8000-0000000000a${i}`, `persona${letter}`] as const,
  );

  beforeEach(async () => {
    for (const [id, username] of PEOPLE) {
      env.identity.add(id, username);
      await wallet().accounts.open(id, OPENING);
    }
    await topup(MARTA, 10_000);
  });

  test('al cuarto destinatario nuevo en diez minutos se paran los envíos, y «he sido yo» los reanuda', async () => {
    const held = { code: 'PAYMENTS_HELD' };
    wallet().ctx.exteriorWaitDays = 0;
    for (const [id] of PEOPLE.slice(0, 3)) await pay(MARTA, id, 100);
    // A quien ya se ha pagado se le puede seguir pagando.
    await pay(MARTA, PEOPLE[0]![0], 100);
    await expect(pay(MARTA, PEOPLE[3]![0], 100)).rejects.toMatchObject(held);
    await expect(pay(MARTA, PEOPLE[0]![0], 100)).rejects.toMatchObject(held);
    await expect(
      wallet().sepa.send(MARTA, {
        iban: sandboxIban('0000000077'),
        beneficiary: 'Otra persona',
        concept: '',
        amountCents: 100,
        instant: false,
        idempotencyKey: uuidv7(),
      }),
    ).rejects.toMatchObject(held);
    expect(await balance(MARTA)).toBe(9600);
    expect((await wallet().fraud.state(MARTA)).heldUntil).toBeTruthy();
    const alerts = () => wallet().securityCenter.notices!(viewer(MARTA));
    const [alert] = await alerts();
    expect(alert).toMatchObject({ kind: 'banco.hold', topic: 'seguridad' });
    // La fecha es la de la parada: mirarlo otra vez no lo vuelve a hacer nuevo.
    later(MINUTE);
    expect(await alerts()).toEqual([alert]);
    // La parada es de quien paga: Laia sigue pudiendo enviar.
    await topup(LAIA, 500);
    await pay(LAIA, MARTA, 100);

    await wallet().fraud.release(MARTA);
    // Tras confirmar, lo pagado antes ya no cuenta: el cuarto destinatario nuevo cobra.
    await pay(MARTA, PEOPLE[3]![0], 100);
    expect((await wallet().fraud.state(MARTA)).heldUntil).toBeNull();
  });

  test('pagos espaciados a gente nueva no paran nada, y la parada caduca sola', async () => {
    for (const [id] of PEOPLE) {
      await pay(MARTA, id, 100);
      later(11 * MINUTE);
    }
    expect((await wallet().fraud.state(MARTA)).heldUntil).toBeNull();
    env.identity.add(NADIE, 'nadie');
    await wallet().accounts.open(NADIE, OPENING);
    await topup(LAIA, 1000);
    for (const [id] of PEOPLE.slice(0, 3)) await pay(LAIA, id, 100);
    await expect(pay(LAIA, PEOPLE[3]![0], 100)).rejects.toMatchObject({ code: 'PAYMENTS_HELD' });
    later(31 * MINUTE);
    await pay(LAIA, PEOPLE[3]![0], 100);
  });

  test('la llamada anunciada por el equipo consta diez minutos y solo para esa persona', async () => {
    expect((await wallet().fraud.state(MARTA)).staffCallSince).toBeNull();
    await wallet().fraud.announceCall(MARTA);
    expect((await wallet().fraud.state(MARTA)).staffCallSince).toBeTruthy();
    expect((await wallet().fraud.state(LAIA)).staffCallSince).toBeNull();
    later(11 * MINUTE);
    expect((await wallet().fraud.state(MARTA)).staffCallSince).toBeNull();
  });

  test('cada cargo y cada ingreso que no es de una persona tiene su aviso, sin el comercio', async () => {
    const charged = await wallet().merchants.charge(
      MARTA,
      {
        amountCents: 2000,
        merchant: 'Can Segre',
        idempotencyKey: uuidv7(),
      },
      'comida',
    );
    await wallet().merchants.refund(MARTA, {
      movementId: charged.id,
      amountCents: 500,
      idempotencyKey: uuidv7(),
    });
    const notices = await wallet().center.notices!(viewer(MARTA));
    expect(notices).toMatchObject([
      { kind: 'banco.income', detail: '500', actors: [] },
      { kind: 'banco.charge', detail: '2000', ref: charged.id },
    ]);
    expect(JSON.stringify(notices)).not.toContain('Can Segre');
  });
});
