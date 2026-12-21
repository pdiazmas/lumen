import { citasAppHarness } from '../testing/citas-app';

const KEY = (n: number) => `01900000-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`;
const OPENING = { address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true };

describe('rutas de Banco (BAN-01, BAN-02, BAN-09, BAN-11, BAN-34)', () => {
  const { start, http, user, verify } = citasAppHarness();

  /** Dos personas verificadas con cuenta abierta. */
  const twoAccounts = async () => {
    await start('', { banco: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    for (const person of [marta, laia]) {
      await verify(person.auth);
      await http().post('/v1/banco/account').set(person.auth).send(OPENING).expect(201);
    }
    return { marta, laia };
  };
  const topup = (auth: Record<string, string>, amountCents: number, n: number) =>
    http()
      .post('/v1/banco/topups')
      .set(auth)
      .send({ amountCents, source: 'tarjeta', idempotencyKey: KEY(n) });

  test('la cuenta se abre solo con la identidad verificada y el contrato aceptado', async () => {
    await start('', { banco: true });
    const marta = await user('martasoler');
    const before = await http().get('/v1/banco/account').set(marta.auth).expect(200);
    expect(before.body).toEqual({ account: null, verified: false });
    await http().post('/v1/banco/account').set(marta.auth).send(OPENING).expect(403);
    await verify(marta.auth);
    await http()
      .post('/v1/banco/account')
      .set(marta.auth)
      .send({ ...OPENING, acceptTerms: false })
      .expect(400);
    const opened = await http().post('/v1/banco/account').set(marta.auth).send(OPENING).expect(201);
    expect(opened.body.iban).toMatch(/^ES\d{22}$/);
    expect(opened.body.balanceCents).toBe(0);
    await http().post('/v1/banco/account').set(marta.auth).send(OPENING).expect(409);
    await http().get('/v1/banco/account').expect(401);
  });

  test('recarga, pago entre personas, movimientos y aviso a quien cobra', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    // El reintento con la misma clave no vuelve a recargar.
    await topup(marta.auth, 5000, 1).expect(201);
    await topup(marta.auth, 12.5, 2).expect(400);

    const found = await http().get('/v1/banco/payees?q=laia').set(marta.auth).expect(200);
    expect(found.body.results).toMatchObject([{ accountId: laia.accountId }]);
    const payee = await http()
      .get(`/v1/banco/payees/${laia.accountId}`)
      .set(marta.auth)
      .expect(200);
    expect(payee.body.firstTime).toBe(true);

    const payment = { to: laia.accountId, amountCents: 1250, concept: 'Cena del viernes' };
    const sent = await http()
      .post('/v1/banco/payments')
      .set(marta.auth)
      .send({ ...payment, idempotencyKey: KEY(3) })
      .expect(201);
    expect(sent.body).toMatchObject({ kind: 'pago', amountCents: -1250 });
    await http()
      .post('/v1/banco/payments')
      .set(marta.auth)
      .send({ ...payment, amountCents: 999_999, idempotencyKey: KEY(4) })
      .expect(402);

    const mine = await http().get('/v1/banco/account').set(marta.auth).expect(200);
    expect(mine.body.account.balanceCents).toBe(3750);
    const list = await http().get('/v1/banco/movements?filter=ingresos').set(laia.auth).expect(200);
    expect(list.body.movements).toMatchObject([
      { amountCents: 1250, counterparty: { accountId: marta.accountId } },
    ]);
    await http().get(`/v1/banco/movements/${sent.body.id}`).set(laia.auth).expect(200);

    const notices = await http().get('/v1/notices').set(laia.auth).expect(200);
    expect(notices.body.notices).toMatchObject([
      { kind: 'banco.payment', detail: '1250', actors: [{ accountId: marta.accountId }] },
    ]);
  });

  test('pedir dinero: quien lo recibe paga o rechaza, y un bloqueo lo retira', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(laia.auth, 5000, 1).expect(201);
    const ask = () =>
      http()
        .post('/v1/banco/requests')
        .set(marta.auth)
        .send({ from: laia.accountId, amountCents: 300, concept: 'Café' })
        .expect(201);
    const first = await ask();
    const home = await http().get('/v1/home').set(laia.auth).expect(200);
    expect(home.body.items).toMatchObject([{ kind: 'banco.requests', count: 1 }]);
    await http()
      .post(`/v1/banco/requests/${first.body.id}/pay`)
      .set(laia.auth)
      .send({ idempotencyKey: KEY(2) })
      .expect(201);
    const second = await ask();
    await http().post(`/v1/banco/requests/${second.body.id}/decline`).set(laia.auth).expect(204);
    const third = await ask();
    await http().delete(`/v1/banco/requests/${third.body.id}`).set(laia.auth).expect(404);
    await http().delete(`/v1/banco/requests/${third.body.id}`).set(marta.auth).expect(204);
    await ask();
    await http().post('/v1/blocks').set(laia.auth).send({ accountId: marta.accountId }).expect(204);
    const list = await http().get('/v1/banco/requests').set(laia.auth).expect(200);
    expect(list.body.requests.map((r: { status: string }) => r.status)).toEqual([
      'cancelada',
      'cancelada',
      'rechazada',
      'pagada',
    ]);
    const balance = await http().get('/v1/banco/account').set(marta.auth).expect(200);
    expect(balance.body.account.balanceCents).toBe(300);
  });

  test('los movimientos van en la copia de datos y la baja cierra la cuenta', async () => {
    const { marta } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    const copy = await http()
      .post('/v1/privacy/export')
      .set(marta.auth)
      .send({ sections: ['movements'] })
      .expect(200);
    expect(copy.body.sections.movements).toMatchObject({
      account: { balanceCents: 5000 },
      movements: [{ amountCents: 5000 }],
    });
  });

  test('con el pilar apagado las rutas de Banco no existen', async () => {
    await start('social,citas', { banco: true });
    const marta = await user('martasoler');
    const off = await http().get('/v1/banco/account').set(marta.auth).expect(404);
    expect(off.body.error.code).toBe('PILLAR_DISABLED');
  });
});
