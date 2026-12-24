import { uuidv7 } from '@lumen/crypto';
import {
  balance,
  env,
  JORDI,
  LAIA,
  later,
  MARTA,
  NADIE,
  OPENING,
  pay,
  topup,
  wallet,
  useWallet,
} from './support';

useWallet();

describe('Pagos entre personas (BAN-09)', () => {
  test('no se paga a uno mismo, a quien no tiene cuenta ni con un bloqueo de por medio', async () => {
    await topup(MARTA, 10_000);
    await expect(pay(MARTA, MARTA, 100)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(pay(MARTA, JORDI, 100)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    env.identity.block(LAIA, MARTA);
    await expect(pay(MARTA, LAIA, 100)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await balance(MARTA)).toBe(10_000);
  });

  test('destinatarios: recientes, búsqueda solo con cuenta y aviso de primera vez', async () => {
    env.identity.add(JORDI, 'jordimas');
    await topup(MARTA, 10_000);
    expect(await wallet().payments.payees(MARTA, undefined)).toEqual({ recent: [], results: [] });
    expect((await wallet().payments.payee(MARTA, LAIA)).firstTime).toBe(true);
    await pay(MARTA, LAIA, 100);
    expect((await wallet().payments.payee(MARTA, LAIA)).firstTime).toBe(false);
    const found = await wallet().payments.payees(MARTA, '@jo');
    expect(found.recent.map((p) => p.username)).toEqual(['laiagiro']);
    expect(found.results).toEqual([]);
    await wallet().accounts.open(JORDI, OPENING);
    const withAccount = await wallet().payments.payees(MARTA, 'jo');
    expect(withAccount.results.map((p) => p.username)).toEqual(['jordimas']);
    env.identity.block(MARTA, LAIA);
    expect((await wallet().payments.payees(MARTA, undefined)).recent).toEqual([]);
    await expect(wallet().payments.payee(MARTA, LAIA)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    env.identity.remove(JORDI);
    await expect(wallet().payments.payee(MARTA, JORDI)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Peticiones de dinero (BAN-09)', () => {
  const ask = () =>
    wallet().requests.create(MARTA, { from: LAIA, amountCents: 1250, concept: 'Cena' });

  test('quien la recibe la paga una sola vez aunque repita la operación', async () => {
    await topup(LAIA, 5000);
    const request = await ask();
    expect(request).toMatchObject({ mine: true, status: 'pendiente', person: { accountId: LAIA } });
    expect((await wallet().requests.pendingFor(LAIA))[0]).toMatchObject({ mine: false });
    const key = uuidv7();
    const paid = await wallet().requests.pay(LAIA, request.id, { idempotencyKey: key });
    expect(paid).toMatchObject({ amountCents: -1250, concept: 'Cena' });
    const again = await wallet().requests.pay(LAIA, request.id, { idempotencyKey: key });
    expect(again.id).toBe(paid.id);
    await expect(
      wallet().requests.pay(LAIA, request.id, { idempotencyKey: uuidv7() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await balance(MARTA)).toBe(1250);
    expect((await wallet().requests.list(MARTA)).requests[0]?.status).toBe('pagada');
    expect(await wallet().requests.pendingFor(LAIA)).toEqual([]);
  });

  test('sin saldo no se paga y la petición sigue pendiente', async () => {
    const request = await ask();
    await expect(
      wallet().requests.pay(LAIA, request.id, { idempotencyKey: uuidv7() }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect((await wallet().requests.list(LAIA)).requests[0]?.status).toBe('pendiente');
  });

  test('solo la rechaza quien la recibe y solo la retira quien la hizo', async () => {
    const first = await ask();
    const key = { idempotencyKey: uuidv7() };
    await expect(wallet().requests.pay(MARTA, first.id, key)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(wallet().requests.decline(MARTA, first.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await wallet().requests.decline(LAIA, first.id);
    await expect(wallet().requests.cancel(MARTA, first.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    later();
    const second = await ask();
    await expect(wallet().requests.cancel(LAIA, second.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await wallet().requests.cancel(MARTA, second.id);
    const statuses = (await wallet().requests.list(MARTA)).requests.map((r) => r.status);
    expect(statuses).toEqual(['cancelada', 'rechazada']);
  });

  test('no se pide a quien no tiene cuenta, y un bloqueo retira lo pendiente', async () => {
    await expect(
      wallet().requests.create(MARTA, { from: JORDI, amountCents: 100, concept: '' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await ask();
    await wallet().onBlocked(LAIA, MARTA);
    expect((await wallet().requests.list(MARTA)).requests[0]?.status).toBe('cancelada');
    env.identity.remove(LAIA);
    expect((await wallet().requests.list(MARTA)).requests).toEqual([]);
  });
});

describe('Dividir gastos (BAN-12)', () => {
  const split = (people: string[], totalCents = 10_000) =>
    wallet().splits.create(MARTA, { totalCents, concept: 'Cena de Navidad', people });

  test('reparte a partes iguales, pide su parte a cada persona y sigue quién ha pagado', async () => {
    env.identity.add(JORDI, 'jordipuig');
    await wallet().accounts.open(JORDI, OPENING);
    await topup(LAIA, 5_000);
    const created = await split([LAIA, JORDI]);
    // 100,00 € entre tres: 33,33 € cada una y el céntimo que sobra lo pone quien divide.
    expect(created).toMatchObject({ totalCents: 10_000, shareCents: 3_333 });
    expect(created.shares.map((share) => share.status)).toEqual(['pendiente', 'pendiente']);
    const [asked] = await wallet().requests.pendingFor(LAIA);
    expect(asked).toMatchObject({ amountCents: 3_333, concept: 'Cena de Navidad' });
    await wallet().requests.pay(LAIA, asked!.id, { idempotencyKey: uuidv7() });
    const [jordis] = await wallet().requests.pendingFor(JORDI);
    await wallet().requests.decline(JORDI, jordis!.id);
    const [seen] = await wallet().splits.list(MARTA);
    const statusOf = Object.fromEntries(seen!.shares.map((s) => [s.person.username, s.status]));
    expect(statusOf).toEqual({ laiagiro: 'pagada', jordipuig: 'rechazada' });
    expect(await balance(MARTA)).toBe(3_333);
    expect(await wallet().splits.list(LAIA)).toEqual([]);
  });

  test('no se divide con quien no tiene cuenta, con quien hay bloqueo ni por menos de un céntimo', async () => {
    await expect(split([NADIE])).rejects.toMatchObject({ code: 'NOT_FOUND' });
    env.identity.block(LAIA, MARTA);
    await expect(split([LAIA])).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await wallet().splits.list(MARTA)).toEqual([]);
  });
});
