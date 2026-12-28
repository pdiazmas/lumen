import { sandboxIban } from '../sandbox';
import { uuidv7 } from '@lumen/crypto';
import {
  balance,
  env,
  LAIA,
  later,
  ledgerTotal,
  MARTA,
  pay,
  topup,
  useWallet,
  wallet,
} from './support';

useWallet();

const DAY = 86_400_000;
const OUTSIDE = sandboxIban('0000000077');
const out = (iban: string, amountCents: number) =>
  wallet().sepa.send(MARTA, {
    iban,
    beneficiary: 'Marta Soler',
    amountCents,
    concept: '',
    instant: true,
    idempotencyKey: uuidv7(),
  });

describe('El dinero de quien no puede usar Banco entero (EST3-03)', () => {
  test.each([
    ['restringida', () => void env.identity.restricted.add(MARTA)],
    ['cerrada por moderación', () => void env.identity.closed.add(MARTA)],
    ['sin la identidad verificada', () => env.identity.add(MARTA, 'martasoler', false)],
  ])('%s: ni paga ni recarga, pero cobra lo suyo y se lo lleva a su banco', async (_, limit) => {
    await topup(MARTA, 5000);
    const card = await wallet().cards.create(MARTA, { kind: 'virtual' });
    const pot = await wallet().pots.create(MARTA, { name: 'Viaje', goalCents: null });
    const move = { amountCents: 2000, idempotencyKey: uuidv7() };
    await wallet().pots.move(MARTA, pot.id, move, 'in');
    later(8 * DAY);
    limit();
    if (!env.identity.closed.has(MARTA)) {
      const refused = { code: 'FORBIDDEN' };
      await expect(pay(MARTA, LAIA, 100)).rejects.toMatchObject(refused);
      await expect(topup(MARTA, 100)).rejects.toMatchObject(refused);
      const { iban } = await wallet().accounts.require(LAIA);
      await expect(out(iban!, 100)).rejects.toMatchObject(refused);
      await expect(
        wallet().cards.purchase(MARTA, card.id, {
          amountCents: 100,
          merchant: 'Cine',
          channel: 'online',
          abroad: false,
          category: null,
          idempotencyKey: uuidv7(),
        }),
      ).rejects.toMatchObject(refused);
    }
    await topup(LAIA, 700);
    await wallet().payments.payroll(
      LAIA,
      { to: MARTA, amountCents: 700, concept: 'Turno', idempotencyKey: uuidv7() },
      'contrato:1',
    );
    await wallet().pots.close(MARTA, pot.id);
    await out(OUTSIDE, 5700);
    expect(await balance(MARTA)).toBe(0);
    await wallet().purgeAccount(MARTA);
  });

  test('cerrada por estafa no saca su dinero hasta que soporte lo aprueba', async () => {
    later(8 * DAY);
    await topup(MARTA, 1000);
    env.identity.closed.add(MARTA);
    env.identity.held.add(MARTA);
    await expect(out(OUTSIDE, 400)).rejects.toMatchObject({ code: 'FUNDS_HELD' });
    env.identity.held.delete(MARTA);
    await out(OUTSIDE, 400);
    expect(await balance(MARTA)).toBe(600);
  });

  test('con una medida se queda en la cuenta lo que debe por turnos, y nada más', async () => {
    later(8 * DAY);
    await topup(MARTA, 1000);
    env.wages.set(MARTA, 300);
    // Sin medida es cosa suya: antes de irse de LUMEN ya se le pide que pague.
    await out(OUTSIDE, 100);
    env.identity.restricted.add(MARTA);
    await expect(out(OUTSIDE, 601)).rejects.toMatchObject({ code: 'WAGES_OWED' });
    expect(await balance(MARTA)).toBe(900);
    await out(OUTSIDE, 600);
    expect(await balance(MARTA)).toBe(300);
  });

  test('la restringida sabe que lo está, no que le falte verificar la identidad', async () => {
    expect(await wallet().accounts.status(MARTA)).not.toHaveProperty('restricted');
    env.identity.restricted.add(MARTA);
    expect(await wallet().accounts.status(MARTA)).toMatchObject({
      verified: true,
      restricted: true,
    });
  });

  test('lo que se devuelve a quien ya se dio de baja espera sin titular, una sola vez', async () => {
    await topup(MARTA, 1000);
    const { id } = await wallet().merchants.charge(
      MARTA,
      { amountCents: 1000, merchant: 'Bar', idempotencyKey: uuidv7() },
      'comida',
    );
    await wallet().purgeAccount(MARTA);
    const refund = { movementId: id, amountCents: 1000, idempotencyKey: uuidv7() };
    const first = await wallet().merchants.refund(MARTA, refund);
    expect((await wallet().merchants.refund(MARTA, refund)).id).toBe(first.id);
    const unclaimed = await wallet().accounts.system('sin-titular');
    expect((await wallet().accounts.byId(unclaimed.id))!.system).toBe('sin-titular');
    const { rows } = await env.client.query<{ total: string }>(
      `select sum(amount_cents) as total from wallet.entries where account_id = '${unclaimed.id}'`,
    );
    expect(Number(rows[0]!.total)).toBe(1000);
    expect(await ledgerTotal()).toBe(0);
  });
});

test('la copia lleva también las peticiones con quien ya no tiene cuenta, sin su nombre', async () => {
  await wallet().requests.create(MARTA, { from: LAIA, amountCents: 300, concept: 'Café' });
  env.identity.remove(LAIA);
  expect((await wallet().requests.list(MARTA)).requests).toEqual([]);
  expect((await wallet().exportAccount(MARTA))!.requests).toMatchObject([
    { concept: 'Café', person: null, mine: true },
  ]);
});

test('repetir algo ya hecho no vuelve a pasar las reglas de la otra persona', async () => {
  const idempotencyKey = uuidv7();
  const ask = { from: LAIA, amountCents: 300, concept: 'Café', idempotencyKey };
  const { id } = await wallet().requests.create(MARTA, ask);
  env.identity.block(MARTA, LAIA);
  expect((await wallet().requests.create(MARTA, ask)).id).toBe(id);
});

test('las compras rechazadas se apuntan una vez por intento, no llevan a una tarjeta cancelada y caducan', async () => {
  const { id } = await wallet().cards.create(MARTA, { kind: 'virtual' });
  const purchase = {
    amountCents: 100,
    merchant: 'Cine',
    channel: 'online',
    abroad: false,
    category: null,
    idempotencyKey: uuidv7(),
  } as const;
  const buy = () => wallet().cards.purchase(MARTA, id, purchase);
  await expect(buy()).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
  await expect(buy()).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
  expect(await wallet().cards.declines(MARTA, id)).toHaveLength(1);
  const since = new Date(0);
  expect(await wallet().cards.declinesSince(MARTA, since)).toMatchObject([{ cardId: id }]);
  await wallet().cards.cancel(MARTA, id);
  expect(await wallet().cards.declinesSince(MARTA, since)).toMatchObject([{ cardId: null }]);
  later(366 * DAY);
  await wallet().cards.purgeExpired();
  expect(await wallet().cards.declinesSince(MARTA, since)).toEqual([]);
});
