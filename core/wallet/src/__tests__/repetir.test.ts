/** Repetir una operación tras un corte: ni se paga dos veces ni se dice que no existe (ROB-01 a 08). */
import { uuidv7 } from '@lumen/crypto';
import { addDays, dayOf } from '../calendar';
import { sandboxIban } from '../index';
import {
  balance,
  drain,
  env,
  JORDI,
  LAIA,
  MARTA,
  MINUTE,
  topup,
  useWallet,
  wallet,
} from './support';

useWallet();

const DAY = 24 * 60 * MINUTE;
const CONFLICT = { code: 'CONFLICT' };
const tomorrow = () => addDays(dayOf(env.clock.now()), 1);

test('programar, pedir y dividir con la misma clave hacen una sola cosa', async () => {
  env.identity.add(JORDI, 'jordimas');
  const idempotencyKey = uuidv7();
  const plan = {
    to: LAIA,
    amountCents: 500,
    concept: 'Alquiler',
    every: 'mensual',
    startsOn: tomorrow(),
    idempotencyKey,
  } as const;
  const planned = await wallet().scheduled.create(MARTA, plan);
  expect(await wallet().scheduled.create(MARTA, plan)).toEqual(planned);
  expect(await wallet().scheduled.list(MARTA)).toHaveLength(1);
  await expect(
    wallet().scheduled.create(MARTA, { ...plan, amountCents: 501 }),
  ).rejects.toMatchObject(CONFLICT);

  const ask = { from: LAIA, amountCents: 500, concept: 'Taxi', idempotencyKey };
  const asked = await wallet().requests.create(MARTA, ask);
  expect(await wallet().requests.create(MARTA, ask)).toEqual(asked);
  await expect(wallet().requests.create(MARTA, { ...ask, concept: 'Tren' })).rejects.toMatchObject(
    CONFLICT,
  );

  const split = { totalCents: 1000, concept: 'Cena', people: [LAIA], idempotencyKey };
  const divided = await wallet().splits.create(MARTA, split);
  expect(await wallet().splits.create(MARTA, split)).toEqual(divided);
  await expect(wallet().splits.create(MARTA, { ...split, totalCents: 1200 })).rejects.toMatchObject(
    CONFLICT,
  );
  // Dos peticiones en total: la suelta y la del gasto.
  expect((await wallet().requests.list(LAIA)).requests).toHaveLength(2);
});

test('sin clave, como las apps anteriores, cada petición es otra', async () => {
  const ask = { from: LAIA, amountCents: 500, concept: 'Taxi' };
  await wallet().requests.create(MARTA, ask);
  await wallet().requests.create(MARTA, ask);
  expect((await wallet().requests.list(LAIA)).requests).toHaveLength(2);
});

test('el reintento de un envío hecho responde aunque haya habido un bloqueo entre medias', async () => {
  await topup(MARTA, 1000);
  const body = { to: LAIA, amountCents: 100, concept: 'Café', idempotencyKey: uuidv7() };
  const paid = await wallet().payments.pay(MARTA, body);
  const { iban } = await wallet().accounts.require(LAIA);
  const transfer = {
    iban: iban!,
    beneficiary: 'Laia',
    amountCents: 100,
    concept: '',
    instant: true,
    idempotencyKey: uuidv7(),
  };
  const sent = await wallet().sepa.send(MARTA, transfer);
  env.identity.block(MARTA, LAIA);
  expect((await wallet().payments.pay(MARTA, body)).id).toBe(paid.id);
  expect((await wallet().sepa.send(MARTA, transfer)).id).toBe(sent.id);
  await expect(
    wallet().payments.pay(MARTA, { ...body, idempotencyKey: uuidv7() }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    wallet().sepa.send(MARTA, { ...transfer, idempotencyKey: uuidv7() }),
  ).rejects.toMatchObject({ code: 'TRANSFER_WAIT' });
  expect(await balance(MARTA)).toBe(800);
});

test('un choque entre transacciones se repite solo; un fallo cualquiera, no', async () => {
  const clash = Object.assign(new Error('interbloqueo'), { code: '40P01' });
  const work = jest
    .fn()
    .mockRejectedValueOnce(new Error('consulta', { cause: clash }))
    .mockResolvedValue('hecho');
  expect(await wallet().ledger.run(work)).toBe('hecho');
  const stuck = jest.fn().mockRejectedValue(clash);
  await expect(wallet().ledger.run(stuck)).rejects.toBe(clash);
  expect(stuck).toHaveBeenCalledTimes(3);
  const broken = jest.fn().mockRejectedValue(new Error('otro'));
  await expect(wallet().ledger.run(broken)).rejects.toThrow('otro');
  expect(broken).toHaveBeenCalledTimes(1);
});

test('la comisión de una liquidación sale con ella y una sola vez', async () => {
  await topup(MARTA, 2000);
  await wallet().merchants.charge(
    MARTA,
    { amountCents: 2000, merchant: 'Can Segre', idempotencyKey: uuidv7() },
    'comida',
  );
  const payout = {
    amountCents: 1700,
    feeCents: 300,
    merchant: 'Can Segre',
    idempotencyKey: uuidv7(),
  };
  await wallet().merchants.payout(LAIA, payout);
  await wallet().merchants.payout(LAIA, payout);
  const of = async (name: 'comercios' | 'comisiones') =>
    wallet().ledger.balance((await wallet().accounts.system(name)).id);
  expect([await of('comercios'), await of('comisiones')]).toEqual([0, 300]);
  expect(await balance(LAIA)).toBe(1700);
  // Sin dinero para la comisión no sale tampoco la liquidación.
  await topup(MARTA, 1000);
  await wallet().merchants.charge(
    MARTA,
    { amountCents: 1000, merchant: 'Can Segre', idempotencyKey: uuidv7() },
    'comida',
  );
  await expect(
    wallet().merchants.payout(LAIA, { ...payout, amountCents: 900, idempotencyKey: uuidv7() }),
  ).rejects.toMatchObject(CONFLICT);
  expect([await of('comercios'), await balance(LAIA)]).toEqual([1000, 1700]);
});

test('un programado semanal paga cada semana, y los reintentos esperan a que se pueda', async () => {
  await topup(MARTA, 1000);
  await wallet().scheduled.create(MARTA, {
    to: LAIA,
    amountCents: 400,
    concept: '',
    every: 'semanal',
    startsOn: tomorrow(),
  });
  env.clock.offsetMs += DAY;
  expect(await wallet().scheduled.runDue()).toBe(1);
  env.clock.offsetMs += 7 * DAY;
  // Con los envíos parados se espera; al decir «he sido yo», sale en la siguiente pasada.
  await wallet().fraud.hold(MARTA);
  expect(await wallet().scheduled.runDue()).toBe(0);
  await wallet().fraud.release(MARTA);
  expect(await wallet().scheduled.runDue()).toBe(1);
  expect(await balance(LAIA)).toBe(800);
  // Sin saldo el día que toca, se paga al siguiente si ha llegado dinero.
  env.clock.offsetMs += 7 * DAY;
  expect(await wallet().scheduled.runDue()).toBe(0);
  await topup(MARTA, 200);
  env.clock.offsetMs += DAY;
  expect(await wallet().scheduled.runDue()).toBe(1);
  expect(await balance(LAIA)).toBe(1200);
});

test('transferir: se comprueba el nombre sin decir el de verdad, y la espera de una cuenta nueva', async () => {
  const check = (beneficiary: string, iban = sandboxIban('0000000077')) =>
    wallet().sepa.check(MARTA, { iban, beneficiary });
  expect(await check('Quien sea')).toEqual({
    name: 'sin-comprobar',
    availableOn: dayOf(new Date(env.clock.now().getTime() + 7 * DAY)),
  });
  const { iban } = await wallet().accounts.require(LAIA);
  expect((await check('Pepe Falso', iban!)).name).toBe('sin-comprobar');
  env.identity.accounts.get(LAIA)!.displayName = 'Laia Giró Puig';
  expect(await check('GIRO, Laia', iban!)).toEqual({ name: 'coincide', availableOn: null });
  expect((await check('Pepe Falso', iban!)).name).toBe('no-coincide');
  expect((await check('Laia Falsa', iban!)).name).toBe('no-coincide');
  // Ni el nombre de pila ni una lista de nombres sirven para ir adivinando.
  expect((await check('Laia', iban!)).name).toBe('no-coincide');
  expect((await check('Marc Laia Joan Giró Pau Puig', iban!)).name).toBe('no-coincide');
  env.identity.block(MARTA, LAIA);
  expect((await check('Pepe Falso', iban!)).name).toBe('sin-comprobar');
  env.clock.offsetMs += 7 * DAY;
  expect((await check('Quien sea')).availableOn).toBeNull();
});

test('lo ya hecho se dice aunque llegue una medida o quien cobró se dé de baja', async () => {
  const key = uuidv7();
  const added = await topup(MARTA, 1000, key);
  const body = { to: LAIA, amountCents: 100, concept: 'Café', idempotencyKey: uuidv7() };
  const paid = await wallet().payments.pay(MARTA, body);
  await drain(LAIA, MARTA);
  await wallet().purgeAccount(LAIA);
  expect((await wallet().payments.pay(MARTA, body)).id).toBe(paid.id);
  env.identity.restricted.add(MARTA);
  expect((await topup(MARTA, 1000, key)).id).toBe(added.id);
  await expect(topup(MARTA, 1000)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(await balance(MARTA)).toBe(1000);
});

test('repetir la creación de una hucha no crea otra', async () => {
  const pot = { name: 'Viaje', goalCents: 90_000, idempotencyKey: uuidv7() };
  const { id } = await wallet().pots.create(MARTA, pot);
  expect((await wallet().pots.create(MARTA, pot)).id).toBe(id);
  await expect(wallet().pots.create(MARTA, { ...pot, name: 'Moto' })).rejects.toMatchObject(
    CONFLICT,
  );
  expect((await wallet().pots.list(MARTA)).pots).toHaveLength(1);
});
