import { uuidv7 } from '@lumen/crypto';
import { sql } from 'drizzle-orm';
import { isValidIban, sandboxCardSecrets, sandboxIban } from '../index';
import { PAGE_SIZE } from '../movements';
import { nextRun } from '../scheduled';
import { setupWallet } from '../testing';

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const JORDI = '01900000-0000-7000-8000-000000000003';
const NADIE = '01900000-0000-7000-8000-00000000000f';
const OPENING = {
  address: 'Carrer Major 1, Lleida',
  employment: 'empleado',
  acceptTerms: true,
} as const;
const MINUTE = 60_000;

let env: Awaited<ReturnType<typeof setupWallet>>;
const wallet = () => env.wallet;
const later = (ms = MINUTE) => {
  env.clock.offsetMs += ms;
};
const balance = async (ownerId: string) =>
  (await wallet().accounts.status(ownerId)).account?.balanceCents;
const topup = (ownerId: string, amountCents: number, idempotencyKey = uuidv7()) =>
  wallet().payments.topup(ownerId, { amountCents, source: 'tarjeta', idempotencyKey });
const pay = (from: string, to: string, amountCents: number, idempotencyKey = uuidv7()) =>
  wallet().payments.pay(from, { to, amountCents, concept: 'Cena del viernes', idempotencyKey });
/** Deja la cuenta a cero enviando lo que quede: sin eso no hay baja (EST-45). */
const drain = async (ownerId: string, to: string) => {
  const account = await wallet().accounts.require(ownerId);
  const { balanceCents } = await wallet().accounts.view(account);
  if (balanceCents > 0) await pay(ownerId, to, balanceCents);
};
/** Suma de todos los apuntes del libro: tiene que ser siempre cero. */
const ledgerTotal = async () => {
  const { rows } = await env.client.query<{ total: string }>(
    'select coalesce(sum(amount_cents), 0) as total from wallet.entries',
  );
  return Number(rows[0]!.total);
};

beforeEach(async () => {
  env = await setupWallet();
  env.identity.add(MARTA, 'martasoler');
  env.identity.add(LAIA, 'laiagiro');
  env.identity.add(JORDI, 'jordimas', false);
  await wallet().accounts.open(MARTA, OPENING);
  await wallet().accounts.open(LAIA, OPENING);
});
afterEach(() => env.close());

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
    later(25 * 60 * MINUTE);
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
      wallet().merchants.charge(MARTA, {
        amountCents: 1000,
        merchant: 'Can Segre',
        idempotencyKey: uuidv7(),
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await balance(MARTA)).toBe(5000);
  });
});

describe('Libro contable de doble entrada (BAN-02)', () => {
  test('una recarga repetida con la misma clave no mueve el dinero dos veces', async () => {
    const key = uuidv7();
    const first = await topup(MARTA, 5000, key);
    const again = await topup(MARTA, 5000, key);
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ kind: 'recarga', amountCents: 5000, source: 'tarjeta' });
    expect(first.reference).toMatch(/^LUM-[0-9A-F]{8}$/);
    expect(await balance(MARTA)).toBe(5000);
    await expect(topup(MARTA, 7000, key)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await ledgerTotal()).toBe(0);
  });

  test('un pago resta a quien paga y suma a quien cobra, y el libro sigue cuadrado', async () => {
    await topup(MARTA, 10_000);
    const sent = await pay(MARTA, LAIA, 1250);
    expect(sent).toMatchObject({
      kind: 'pago',
      amountCents: -1250,
      concept: 'Cena del viernes',
      counterparty: { username: 'laiagiro' },
    });
    expect(await balance(MARTA)).toBe(8750);
    expect(await balance(LAIA)).toBe(1250);
    expect((await wallet().accounts.status(LAIA)).account?.weekDeltaCents).toBe(1250);
    expect(await ledgerTotal()).toBe(0);
  });

  test('no se puede gastar lo que no hay, ni con dos pagos a la vez', async () => {
    await topup(MARTA, 10_000);
    await expect(pay(MARTA, LAIA, 10_001)).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    const results = await Promise.allSettled([pay(MARTA, LAIA, 6000), pay(MARTA, LAIA, 6000)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await balance(MARTA)).toBe(4000);
    expect(await balance(LAIA)).toBe(6000);
  });

  test('importes que no son céntimos enteros positivos se rechazan', async () => {
    await topup(MARTA, 10_000);
    for (const amount of [0, -5, 10.5, Number.NaN]) {
      await expect(pay(MARTA, LAIA, amount)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
  });

  test('la base de datos rechaza editar o borrar asientos y apuntes descuadrados', async () => {
    const movement = await topup(MARTA, 5000);
    const run = (query: string) => env.client.query(query);
    await expect(run('update wallet.entries set amount_cents = 1')).rejects.toThrow(/no se edita/);
    await expect(run('delete from wallet.entries')).rejects.toThrow(/no se edita/);
    await expect(run('update wallet.transfers set amount_cents = 1')).rejects.toThrow(
      /no se edita/,
    );
    await expect(run('delete from wallet.transfers')).rejects.toThrow(/no se edita/);
    await expect(run('truncate wallet.entries')).rejects.toThrow(/no se edita/);
    await expect(run('truncate wallet.transfers cascade')).rejects.toThrow(/no se edita/);
    const account = await wallet().accounts.require(LAIA);
    await expect(
      wallet().ctx.db.execute(
        sql`insert into wallet.entries (transfer_id, account_id, amount_cents, created_at)
            values (${movement.id}, ${account.id}, 100, now())`,
      ),
    ).rejects.toThrow();
    expect(await ledgerTotal()).toBe(0);
  });
});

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

describe('Movimientos (BAN-02)', () => {
  test('se filtran por gastos, ingresos y entre personas, y uno ajeno no existe', async () => {
    await topup(MARTA, 10_000);
    later();
    const sent = await pay(MARTA, LAIA, 1250);
    later();
    await topup(LAIA, 500);
    later();
    await pay(LAIA, MARTA, 300);
    const list = async (filter: 'todo' | 'gastos' | 'ingresos' | 'personas') =>
      (await wallet().movements.list(MARTA, { filter })).movements.map((m) => m.amountCents);
    expect(await list('todo')).toEqual([300, -1250, 10_000]);
    expect(await list('gastos')).toEqual([-1250]);
    expect(await list('ingresos')).toEqual([300, 10_000]);
    expect(await list('personas')).toEqual([300, -1250]);
    expect((await wallet().movements.get(LAIA, sent.id)).amountCents).toBe(1250);
    env.identity.add(JORDI, 'jordimas');
    await wallet().accounts.open(JORDI, OPENING);
    await expect(wallet().movements.get(JORDI, sent.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(wallet().movements.get(MARTA, uuidv7())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    env.identity.remove(LAIA);
    expect((await wallet().movements.get(MARTA, sent.id)).counterparty).toBeNull();
  });

  test('la lista se pagina con un cursor', async () => {
    for (let i = 0; i < PAGE_SIZE + 2; i++) {
      await topup(MARTA, 100 + i);
      later(1000);
    }
    const first = await wallet().movements.list(MARTA, { filter: 'todo' });
    expect(first.movements).toHaveLength(PAGE_SIZE);
    expect(first.next).toBe(first.movements.at(-1)!.id);
    const second = await wallet().movements.list(MARTA, { filter: 'todo', cursor: first.next! });
    expect(second.movements.map((m) => m.amountCents)).toEqual([101, 100]);
    expect(second.next).toBeNull();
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

describe('Centro, copia de datos y baja (BAN-34, NUC-13, NUC-14)', () => {
  const viewer = (accountId: string) => ({ accountId, sessionId: uuidv7() });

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

describe('Cobros de los pilares (BAN-38)', () => {
  const charge = (amountCents: number, idempotencyKey = uuidv7(), owner = MARTA) =>
    wallet().merchants.charge(owner, { amountCents, merchant: 'Can Segre', idempotencyKey });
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

  test('no se envía a un IBAN mal formado, a la propia cuenta ni sin saldo', async () => {
    const mine = (await wallet().accounts.status(MARTA)).account!;
    await expect(send({ iban: 'ES0000000000000000000000' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(send({ iban: mine.iban })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    later(WEEK);
    await expect(send()).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(await ledgerTotal()).toBe(0);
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

describe('Resumen del mes, presupuesto y extracto (BAN-20, BAN-35)', () => {
  const month = () => env.clock.now().toISOString().slice(0, 7);

  test('suma lo gastado por tipo y lo recibido; las huchas no cuentan', async () => {
    await topup(MARTA, 20_000);
    await pay(MARTA, LAIA, 2_500);
    await pay(MARTA, LAIA, 500);
    await pay(LAIA, MARTA, 1_000);
    await wallet().merchants.charge(MARTA, {
      amountCents: 3_090,
      merchant: 'Can Segre',
      idempotencyKey: uuidv7(),
    });
    const pot = await wallet().pots.create(MARTA, { name: 'Viaje', goalCents: null });
    await wallet().pots.move(MARTA, pot.id, { amountCents: 5_000, idempotencyKey: uuidv7() }, 'in');
    expect(await wallet().insights.summary(MARTA, month())).toEqual({
      month: month(),
      spentCents: 6_090,
      receivedCents: 21_000,
      byKind: [
        { kind: 'compra', cents: 3_090 },
        { kind: 'pago', cents: 3_000 },
      ],
      budgetCents: null,
    });
    expect((await wallet().insights.summary(MARTA, '2020-01')).spentCents).toBe(0);
  });

  test('el presupuesto se pone, se cambia y se quita', async () => {
    await wallet().insights.setBudget(MARTA, 50_000);
    await wallet().insights.setBudget(MARTA, 40_000);
    expect((await wallet().insights.summary(MARTA, month())).budgetCents).toBe(40_000);
    await wallet().insights.setBudget(MARTA, null);
    expect(await wallet().insights.budget(MARTA)).toBeNull();
    await expect(wallet().insights.setBudget(NADIE, 100)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('el extracto cuadra: saldo inicial más movimientos igual a saldo final', async () => {
    await topup(MARTA, 20_000);
    await pay(MARTA, LAIA, 2_500);
    const statement = await wallet().insights.statement(MARTA, month());
    expect(statement).toMatchObject({ openingCents: 0, closingCents: 17_500 });
    expect(statement.iban).toMatch(/^ES/);
    const moved = statement.movements.reduce((sum, m) => sum + m.amountCents, 0);
    expect(statement.openingCents + moved).toBe(statement.closingCents);
    expect(statement.movements.map((m) => m.kind)).toEqual(['recarga', 'pago']);
  });
});

describe('Pagos programados (BAN-40)', () => {
  const DAY = 24 * 60 * MINUTE;
  const day = (offsetDays: number) =>
    new Date(Date.now() + env.clock.offsetMs + offsetDays * DAY).toISOString().slice(0, 10);
  const schedule = (every: 'una-vez' | 'semanal' | 'mensual', startsOn = day(1), to = LAIA) =>
    wallet().scheduled.create(MARTA, {
      to,
      amountCents: 1000,
      concept: 'Alquiler',
      every,
      startsOn,
    });

  test('las fechas siguientes: una semana después o el mismo día del mes siguiente', () => {
    expect(nextRun('una-vez', '2027-01-31')).toBeNull();
    expect(nextRun('semanal', '2027-01-28')).toBe('2027-02-04');
    expect(nextRun('mensual', '2027-01-31')).toBe('2027-02-28');
    expect(nextRun('mensual', '2027-12-15')).toBe('2028-01-15');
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

  test('tras semanas sin servidor se paga una vez, no una por cada fecha pasada (DOR-05)', async () => {
    await topup(MARTA, 9000);
    await schedule('semanal');
    later(22 * DAY);
    expect(await wallet().scheduled.runDue()).toBe(1);
    expect(await wallet().scheduled.runDue()).toBe(0);
    const [left] = await wallet().scheduled.list(MARTA);
    expect(left!.nextOn > day(0)).toBe(true);
  });

  test('sin saldo no se cobra: queda marcado y pasa a la fecha siguiente', async () => {
    const monthly = await schedule('mensual');
    later(DAY);
    expect(await wallet().scheduled.runDue()).toBe(0);
    const [left] = await wallet().scheduled.list(MARTA);
    expect(left).toMatchObject({ id: monthly.id, lastFailed: true });
    expect(left!.nextOn > day(0)).toBe(true);
    expect(await balance(LAIA)).toBe(0);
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
    const old = await buy(cardId, 'Tienda Vieja', 500);
    later(121 * DAY);
    await expect(wallet().disputes.open(MARTA, old.id, claim)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('la nómina es un pago que consta como nómina en las dos cuentas', async () => {
    await topup(LAIA, 6000);
    const paid = await wallet().payments.payroll(LAIA, {
      to: MARTA,
      amountCents: 5500,
      concept: 'Refuerzo de barra',
      idempotencyKey: uuidv7(),
    });
    expect(paid).toMatchObject({ kind: 'nomina', amountCents: -5500 });
    const { movements } = await wallet().movements.list(MARTA, { filter: 'ingresos' });
    expect(movements[0]).toMatchObject({ kind: 'nomina', amountCents: 5500 });
  });

  test('el cashback es el 1 % de lo cobrado y no devuelto, tras el plazo, y se abona una vez', async () => {
    const charge = (amountCents: number) =>
      wallet().merchants.charge(MARTA, {
        amountCents,
        merchant: 'Can Segre',
        idempotencyKey: uuidv7(),
      });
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

describe('Fraude, llamadas del equipo y avisos de cargos (BAN-32, BAN-31, BAN-34)', () => {
  const PEOPLE = ['a', 'b', 'c', 'd'].map(
    (letter, i) => [`01900000-0000-7000-8000-0000000000a${i}`, `persona${letter}`] as const,
  );
  const viewer = (accountId: string) => ({ accountId, sessionId: uuidv7() });

  beforeEach(async () => {
    for (const [id, username] of PEOPLE) {
      env.identity.add(id, username);
      await wallet().accounts.open(id, OPENING);
    }
    await topup(MARTA, 10_000);
  });

  test('al cuarto destinatario nuevo en diez minutos se paran los envíos, y «he sido yo» los reanuda', async () => {
    const held = { code: 'PAYMENTS_HELD' };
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
    expect(await wallet().securityCenter.notices!(viewer(MARTA))).toMatchObject([
      { kind: 'banco.hold', topic: 'seguridad' },
    ]);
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
    const charged = await wallet().merchants.charge(MARTA, {
      amountCents: 2000,
      merchant: 'Can Segre',
      idempotencyKey: uuidv7(),
    });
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
    await expect(wallet().debits.giveBack(MARTA, charged.id, uuidv7())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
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
