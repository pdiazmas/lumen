import { uuidv7 } from '@lumen/crypto';
import { sql } from 'drizzle-orm';
import { monthOf } from '../calendar';
import { PAGE_SIZE } from '../movements';
import {
  balance,
  env,
  JORDI,
  LAIA,
  later,
  ledgerTotal,
  MARTA,
  NADIE,
  OPENING,
  pay,
  topup,
  wallet,
  useWallet,
} from './support';

useWallet();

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

  test('se busca por concepto, comercio, hucha, beneficiario o persona, y nada que no se vea', async () => {
    await topup(MARTA, 50_000);
    await pay(MARTA, LAIA, 1250);
    const { iban } = await wallet().accounts.require(LAIA);
    await wallet().sepa.send(MARTA, {
      iban: iban!,
      beneficiary: 'Fontanería Pons',
      concept: 'Factura 12',
      amountCents: 300,
      instant: true,
      idempotencyKey: uuidv7(),
    });
    await wallet().merchants.charge(
      MARTA,
      { amountCents: 900, merchant: 'Cafè Ç 100%', idempotencyKey: uuidv7() },
      'comida',
    );
    const pot = await wallet().pots.create(MARTA, { name: 'Viaje a Menorca', goalCents: null });
    await wallet().pots.move(
      MARTA,
      pot.id,
      {
        amountCents: 700,
        idempotencyKey: uuidv7(),
      },
      'in',
    );
    const found = async (who: string, q: string, filter: 'todo' | 'ingresos' = 'todo') =>
      (await wallet().movements.list(who, { filter, q })).movements.map((m) => m.amountCents);
    expect(await found(MARTA, 'CENA')).toEqual([-1250]);
    expect(await found(MARTA, 'cafe c')).toEqual([-900]);
    expect(await found(MARTA, '100%')).toEqual([-900]);
    expect(await found(MARTA, '_')).toEqual([]);
    expect(await found(MARTA, 'menorca')).toEqual([-700]);
    expect(await found(MARTA, 'fontaneria')).toEqual([-300]);
    // Por persona sale el pago, pero no de quién es el IBAN al que se transfirió.
    expect(await found(MARTA, 'laiag')).toEqual([-1250]);
    expect(await found(MARTA, 'laiag', 'ingresos')).toEqual([]);
    // Quien recibe una transferencia busca por su concepto; a quién iba escrito no se le dice.
    expect(await found(LAIA, 'factura')).toEqual([300]);
    expect(await found(LAIA, 'fontaneria')).toEqual([]);
    expect(await found(LAIA, 'marta')).toEqual([300, 1250]);
    expect(await found(MARTA, '  ')).toHaveLength(5);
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

describe('Resumen del mes, presupuesto y extracto (BAN-20, BAN-35)', () => {
  const month = () => monthOf(env.clock.now());

  test('suma lo gastado por tipo y lo recibido; las huchas no cuentan', async () => {
    await topup(MARTA, 20_000);
    await pay(MARTA, LAIA, 2_500);
    await pay(MARTA, LAIA, 500);
    await pay(LAIA, MARTA, 1_000);
    await wallet().merchants.charge(
      MARTA,
      {
        amountCents: 3_090,
        merchant: 'Can Segre',
        idempotencyKey: uuidv7(),
      },
      'comida',
    );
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
