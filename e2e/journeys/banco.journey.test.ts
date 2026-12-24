import { citasAppHarness } from '@lumen/server/testing';
import { bank, thisMonth } from './bank';

/**
 * Recorrido de Banco (puerta de la fase 7): dos personas abren cuenta, una recarga, envía, le piden
 * y paga, transfiere a un IBAN, ahorra en una hucha y repasa el mes con su presupuesto y su extracto.
 */
describe('recorrido de Banco', () => {
  const harness = citasAppHarness();
  const { start, http } = harness;

  test('del alta al extracto del mes', async () => {
    await start('', { banco: true });
    const { client, balance, nextKey, payLatestRequest } = bank(harness);
    const marta = await client('martasoler', 20_000);
    const laia = await client('laiagiro');

    await http()
      .post('/v1/banco/payments')
      .set(marta.auth)
      .send({ to: laia.accountId, amountCents: 1_250, concept: 'Cena', idempotencyKey: nextKey() })
      .expect(201);
    const notices = await http().get('/v1/notices').set(laia.auth).expect(200);
    expect(notices.body.notices.length).toBeGreaterThan(0);

    await http()
      .post('/v1/banco/requests')
      .set(laia.auth)
      .send({ from: marta.accountId, amountCents: 800, concept: 'Entradas' })
      .expect(201);
    await payLatestRequest(marta.auth);
    expect(await balance(laia.auth)).toBe(2_050);

    const laiaIban = (await http().get('/v1/banco/account').set(laia.auth)).body.account.iban;
    await http()
      .post('/v1/banco/transfers')
      .set(marta.auth)
      .send({
        iban: laiaIban,
        beneficiary: 'Laia Giró',
        amountCents: 5_000,
        concept: 'Alquiler',
        instant: false,
        idempotencyKey: nextKey(),
      })
      .expect(201);

    const pot = await http()
      .post('/v1/banco/pots')
      .set(marta.auth)
      .send({ name: 'Viaje', goalCents: 50_000 })
      .expect(201);
    await http()
      .post(`/v1/banco/pots/${pot.body.id}/deposits`)
      .set(marta.auth)
      .send({ amountCents: 3_000, idempotencyKey: nextKey() })
      .expect(201);
    expect(await balance(marta.auth)).toBe(9_950);

    await http().put('/v1/banco/budget').set(marta.auth).send({ limitCents: 8_000 }).expect(204);
    const summary = await http()
      .get(`/v1/banco/summary?month=${thisMonth()}`)
      .set(marta.auth)
      .expect(200);
    expect(summary.body).toMatchObject({ spentCents: 7_050, budgetCents: 8_000 });
    const statement = await http()
      .get(`/v1/banco/statement?month=${thisMonth()}`)
      .set(marta.auth)
      .expect(200);
    expect(statement.body.openingCents).toBe(0);
    expect(statement.body.closingCents).toBe(await balance(marta.auth));
  });
});
