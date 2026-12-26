import { citasAppHarness } from '../testing/citas-app';

const KEY = (n: number) => `01900000-0000-7000-8000-0000000007${String(n).padStart(2, '0')}`;
const OPENING = {
  address: 'Carrer Major 1, Lleida',
  employment: 'empleado',
  acceptTerms: true,
};
const IN_TWO_DAYS = () => new Date(Date.now() + 48 * 3_600_000).toISOString();

describe('eventos con invitados y bote común (SOC-22)', () => {
  const { start, http, user, verify, social } = citasAppHarness();

  /** Persona adulta con cuenta de Banco y, si se pide, saldo. */
  const banked = async (username: string, key: number, cents = 0) => {
    const person = await user(username);
    await verify(person.auth);
    await http().post('/v1/banco/account').set(person.auth).send(OPENING).expect(201);
    if (cents) {
      await http()
        .post('/v1/banco/topups')
        .set(person.auth)
        .send({
          amountCents: cents,
          source: 'tarjeta',
          idempotencyKey: KEY(key),
        })
        .expect(201);
    }
    return person;
  };
  const balance = async (auth: Record<string, string>) =>
    (await http().get('/v1/banco/account').set(auth).expect(200)).body.account.balanceCents;

  test('invitar, responder y aportar al bote mueve el dinero a quien organiza una sola vez', async () => {
    await start('', { social: true, banco: true });
    const marta = await banked('martasoler', 1);
    const laia = await banked('laiagiro', 2, 5000);
    const body = {
      title: 'Calçotada',
      place: 'Masia de Valls',
      startsAt: IN_TWO_DAYS(),
      description: '',
      guests: [laia.accountId],
      pot: true,
    };
    // Laia aún no sigue a Marta: no se la puede invitar.
    await http().post('/v1/social/events').set(marta.auth).send(body).expect(403);
    await http().post(`/v1/social/follows/${marta.accountId}`).set(laia.auth).expect(201);
    await http()
      .post('/v1/social/events')
      .set(marta.auth)
      .send({ ...body, secret: true })
      .expect(400);
    const created = await http().post('/v1/social/events').set(marta.auth).send(body).expect(201);
    const url = `/v1/social/events/${created.body.id}`;

    const invited = await http().get('/v1/social/events').set(laia.auth).expect(200);
    expect(invited.body.events).toMatchObject([{ title: 'Calçotada', hosting: false }]);
    const replied = await http().put(`${url}/reply`).set(laia.auth).send({ answer: 'voy' });
    expect(replied.body.answer).toBe('voy');

    const payment = { amountCents: 1500, idempotencyKey: KEY(3) };
    const paid = await http().post(`${url}/contributions`).set(laia.auth).send(payment).expect(200);
    expect(paid.body.pot).toEqual({ totalCents: 1500, mineCents: 1500 });
    // Reintentar con la misma clave ni cobra ni suma otra vez.
    await http().post(`${url}/contributions`).set(laia.auth).send(payment).expect(200);
    expect(await balance(laia.auth)).toBe(3500);
    expect(await balance(marta.auth)).toBe(1500);
    expect((await http().get(url).set(marta.auth).expect(200)).body.pot).toEqual({
      totalCents: 1500,
      mineCents: 0,
    });
    // Sin saldo no hay aportación, y el bote no cambia.
    await http()
      .post(`${url}/contributions`)
      .set(laia.auth)
      .send({ amountCents: 250_000, idempotencyKey: KEY(4) })
      .expect(402);
    // Quien organiza no aporta a su propio bote; una persona ajena ni lo ve.
    await http().post(`${url}/contributions`).set(marta.auth).send(payment).expect(409);
    const pol = await user('polserra');
    await http().get(url).set(pol.auth).expect(404);
    await http()
      .post(`${url}/contributions`)
      .set(pol.auth)
      .send({ amountCents: 100, idempotencyKey: KEY(5) })
      .expect(404);
    await http().get(url).expect(401);

    await http().delete(url).set(laia.auth).expect(403);
    await http().delete(url).set(marta.auth).expect(204);
    await http().put(`${url}/reply`).set(laia.auth).send({ answer: 'no-voy' }).expect(409);
    // Cancelado ya no se aporta, pero lo que se pagó antes de un corte se reconoce (R8A-02).
    const again = await http().post(`${url}/contributions`).set(laia.auth).send(payment);
    expect(again.body).toMatchObject({ cancelled: true, pot: { mineCents: 1500 } });
    await http()
      .post(`${url}/contributions`)
      .set(laia.auth)
      .send({ ...payment, idempotencyKey: KEY(6) })
      .expect(409);
    expect(await balance(laia.auth)).toBe(3500);
  });

  /** Un bote cuyo primer pago (15 €, de Laia) se ha cobrado y no se ha anotado: falla la base de Social. */
  const unrecordedPayment = async () => {
    await start('', { social: true, banco: true });
    const marta = await banked('martasoler', 1);
    const laia = await banked('laiagiro', 2, 5000);
    await http().post(`/v1/social/follows/${marta.accountId}`).set(laia.auth).expect(201);
    const created = await http()
      .post('/v1/social/events')
      .set(marta.auth)
      .send({
        ...{ title: 'Cena', place: 'Lleida', description: '', pot: true },
        guests: [laia.accountId],
        startsAt: IN_TWO_DAYS(),
      })
      .expect(201);
    const url = `/v1/social/events/${created.body.id}`;
    const give = (amountCents: number) =>
      http()
        .post(`${url}/contributions`)
        .set(laia.auth)
        .send({ amountCents, idempotencyKey: KEY(3) });
    jest
      .spyOn(social().events, 'recordContribution')
      .mockRejectedValueOnce(new Error('conexión perdida'));
    await give(1500).expect(500);
    expect(await balance(laia.auth)).toBe(3500);
    const settled = async () => {
      await give(1500).expect(200);
      expect((await http().get(url).set(marta.auth).expect(200)).body.pot.totalCents).toBe(1500);
      expect(await balance(laia.auth)).toBe(3500);
    };
    return { url, marta, give, settled };
  };

  test('si el pago salió pero no se anotó, repetirlo lo anota aunque el evento se cancele', async () => {
    const { url, marta, settled } = await unrecordedPayment();
    await http().delete(url).set(marta.auth).expect(204);
    await settled();
  });

  test('reintentar un bote sin anotar con otro importe no anota una cifra que no se cobró', async () => {
    const { give, settled } = await unrecordedPayment();
    expect((await give(4000)).status).toBeGreaterThanOrEqual(400);
    await settled();
  });

  test('sin Banco no se crea un evento con bote', async () => {
    await start('', { social: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    await http().post(`/v1/social/follows/${marta.accountId}`).set(laia.auth).expect(201);
    const body = {
      title: 'Paseo',
      place: 'La Mitjana',
      startsAt: IN_TWO_DAYS(),
      description: '',
      guests: [laia.accountId],
      pot: true,
    };
    await http().post('/v1/social/events').set(marta.auth).send(body).expect(404);
    await http()
      .post('/v1/social/events')
      .set(marta.auth)
      .send({ ...body, pot: false })
      .expect(201);
  });
});
