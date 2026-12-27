import { isValidIban } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { sandboxIban } from '../index';
import {
  balance,
  drain,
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

describe('Cuenta con IBAN (BAN-01)', () => {
  test('el IBAN del banco simulado tiene los dígitos de control correctos', async () => {
    expect(sandboxIban('0000000000')).toMatch(/^ES\d{22}$/);
    expect(isValidIban(sandboxIban('1234567890'))).toBe(true);
    expect(isValidIban('ES0099990001001234567890')).toBe(false);
    expect(isValidIban('no es un iban')).toBe(false);
    const { account } = await wallet().accounts.status(MARTA);
    expect(isValidIban(account!.iban)).toBe(true);
    expect(account).toMatchObject({ balanceCents: 0, weekDeltaCents: 0 });
  });

  test('sin identidad verificada no se abre; con cuenta abierta no se abre otra', async () => {
    expect(await wallet().accounts.status(JORDI)).toEqual({
      account: null,
      verified: false,
      sandbox: true,
    });
    await expect(wallet().accounts.open(JORDI, OPENING)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(wallet().accounts.open(NADIE, OPENING)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(wallet().accounts.open(MARTA, OPENING)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(topup(JORDI, 1000)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('los envíos tienen tope por día y por mes; pasado el día vuelve a haber margen (SEG-72)', async () => {
    await topup(MARTA, 900_000);
    await pay(MARTA, LAIA, 200_000);
    await expect(pay(MARTA, LAIA, 100_001)).rejects.toMatchObject({ code: 'SPENDING_LIMIT' });
    await pay(MARTA, LAIA, 100_000);
    await expect(pay(MARTA, LAIA, 1)).rejects.toMatchObject({ code: 'SPENDING_LIMIT' });
    // Dice cuánto queda y cuándo vuelve a haber (R9B-03).
    const allowance = async () =>
      wallet().ledger.allowance((await wallet().accounts.require(MARTA)).id);
    const spent = await allowance();
    expect(spent.leftCents).toBe(0);
    const inMinutes = (Date.parse(spent.moreAt!) - env.clock.now().getTime()) / MINUTE;
    expect(Math.round(inMinutes)).toBe(24 * 60);
    later(25 * 60 * MINUTE);
    expect(await allowance()).toEqual({ leftCents: 300_000, moreAt: null });
    await pay(MARTA, LAIA, 300_000);
    expect(await balance(MARTA)).toBe(300_000);
  });

  test('varios envíos a la vez no se cuelan por encima del tope (SEG-89)', async () => {
    await topup(MARTA, 900_000);
    await pay(MARTA, LAIA, 150_000);
    const results = await Promise.allSettled([
      pay(MARTA, LAIA, 100_000),
      pay(MARTA, LAIA, 100_000),
      pay(MARTA, LAIA, 100_000),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balance(MARTA)).toBe(650_000);
  });

  test('pagar una petición también cuenta para el tope (SEG-90)', async () => {
    await topup(MARTA, 900_000);
    await pay(MARTA, LAIA, 300_000);
    const request = await wallet().requests.create(LAIA, {
      from: MARTA,
      amountCents: 100,
      concept: 'Café',
    });
    await expect(
      wallet().requests.pay(MARTA, request.id, { idempotencyKey: uuidv7() }),
    ).rejects.toMatchObject({ code: 'SPENDING_LIMIT' });
    expect(await balance(MARTA)).toBe(600_000);
  });

  test('si se retira la verificación, la cuenta deja de pagar y de ser cobrada (SEG-81)', async () => {
    await topup(MARTA, 5000);
    env.identity.add(MARTA, 'martasoler', false);
    await expect(pay(MARTA, LAIA, 1000)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      wallet().merchants.charge(
        MARTA,
        {
          amountCents: 1000,
          merchant: 'Can Segre',
          idempotencyKey: uuidv7(),
        },
        'comida',
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await balance(MARTA)).toBe(5000);
  });
});

describe('Centro, copia de datos y baja (BAN-34, NUC-13, NUC-14)', () => {
  test('avisa del dinero recibido y de las peticiones que esperan respuesta', async () => {
    const { center } = wallet();
    expect(await center.notices!(viewer(JORDI))).toEqual([]);
    expect(await center.homeItems!(viewer(LAIA))).toEqual([]);
    await topup(MARTA, 5000);
    const sent = await pay(MARTA, LAIA, 1250);
    const request = await wallet().requests.create(MARTA, {
      from: LAIA,
      amountCents: 300,
      concept: 'Cena',
    });
    expect(await center.notices!(viewer(LAIA))).toMatchObject([
      { id: `banco.payment:${sent.id}`, kind: 'banco.payment', detail: '1250', ref: sent.id },
      { id: `banco.request:${request.id}`, kind: 'banco.request', detail: '300' },
    ]);
    expect(JSON.stringify(await center.notices!(viewer(LAIA)))).not.toContain('Cena');
    expect(await center.notices!(viewer(MARTA))).toEqual([]);
    expect(await center.homeItems!(viewer(LAIA))).toMatchObject([
      { kind: 'banco.requests', count: 1, actors: [{ accountId: MARTA }] },
    ]);
    later(8 * 24 * 60 * MINUTE);
    expect(await center.notices!(viewer(LAIA))).toHaveLength(1);
  });

  test('la copia trae cuenta, movimientos y peticiones; sin cuenta no hay nada', async () => {
    expect(await wallet().exportAccount(JORDI)).toBeNull();
    await topup(MARTA, 5000);
    later();
    await pay(MARTA, LAIA, 1250);
    await wallet().requests.create(MARTA, { from: LAIA, amountCents: 300, concept: 'Cena' });
    const copy = await wallet().exportAccount(MARTA);
    expect(copy).toMatchObject({
      account: { balanceCents: 3750, address: OPENING.address, employment: 'empleado' },
      movements: [{ amountCents: -1250 }, { amountCents: 5000 }],
      requests: [{ amountCents: 300 }],
    });
  });

  test('la copia lleva todas las peticiones, aunque la app enseñe solo las últimas', async () => {
    await env.client.query(
      `insert into wallet.requests (id, requester_id, payer_id, amount_cents, concept, status, created_at)
       select gen_random_uuid(), $1, $2, 100, 'Café', 'cancelada', now() from generate_series(1, 60)`,
      [MARTA, LAIA],
    );
    expect((await wallet().requests.list(MARTA)).requests).toHaveLength(50);
    expect((await wallet().exportAccount(MARTA))?.requests).toHaveLength(60);
  });

  test('al darse de baja la cuenta se cierra sin datos personales y el libro se conserva', async () => {
    await topup(MARTA, 5000);
    await pay(MARTA, LAIA, 1250);
    await wallet().requests.create(LAIA, { from: MARTA, amountCents: 300, concept: '' });
    // Con dinero dentro no hay baja, y no se toca nada: primero se deja a cero (EST-45).
    await expect(wallet().purgeAccount(MARTA)).rejects.toMatchObject({ code: 'BALANCE_REMAINING' });
    expect(await wallet().accounts.find(MARTA)).not.toBeNull();
    await drain(MARTA, LAIA);
    await wallet().purgeAccount(MARTA);
    env.identity.remove(MARTA);
    expect(await wallet().accounts.find(MARTA)).toBeNull();
    await expect(pay(LAIA, MARTA, 100)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { rows } = await env.client.query<{ address: string | null; n: string }>(
      `select a.address, (select count(*) from wallet.entries) as n
       from wallet.accounts a where a.owner_id = '${MARTA}'`,
    );
    expect(rows[0]).toMatchObject({ address: null });
    expect(Number(rows[0]!.n)).toBe(6);
    expect(await balance(LAIA)).toBe(5000);
    expect(await ledgerTotal()).toBe(0);
  });
});
