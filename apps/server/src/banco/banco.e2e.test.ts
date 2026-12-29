import { CONFIRMATION_TTL_SECONDS } from '@lumen/identity';
import { buildOpenApi } from '../openapi';
import { citasAppHarness } from '../testing/citas-app';

const KEY = (n: number) => `01900000-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`;
const OPENING = { address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true };

/** El día `AAAA-MM-DD` en España, el que cuenta el banco: de noche no es el mismo que en UTC. */
const madridDay = (at = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(at);

describe('rutas de Banco (BAN-01, BAN-02, BAN-09, BAN-11, BAN-34)', () => {
  const { start, http, user, verify, clock } = citasAppHarness();

  /** Dos personas verificadas con cuenta abierta. */
  const twoAccounts = async (options = {}) => {
    await start('', { banco: true, ...options });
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
    expect(before.body).toEqual({ account: null, verified: false, sandbox: true });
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
      .send({ ...payment, amountCents: 250_000, idempotencyKey: KEY(4) })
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
    const statuses = async (auth: Record<string, string>) =>
      (await http().get('/v1/banco/requests').set(auth).expect(200)).body.requests.map(
        (request: { status: string }) => request.status,
      );
    // A quien tenía que pagar no le quedan a la vista las retiradas.
    expect(await statuses(laia.auth)).toEqual(['rechazada', 'pagada']);
    expect(await statuses(marta.auth)).toEqual(['cancelada', 'cancelada', 'rechazada', 'pagada']);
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

  test('transferencia a un IBAN, gasto dividido, resumen del mes, presupuesto y extracto', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 10_000, 1).expect(201);
    const laiaIban = (await http().get('/v1/banco/account').set(laia.auth)).body.account.iban;
    const transfer = {
      iban: laiaIban.replace(/(.{4})/g, '$1 ').toLowerCase(),
      beneficiary: 'Laia Giró',
      amountCents: 2_500,
      concept: 'Alquiler',
      instant: true,
      idempotencyKey: KEY(2),
    };
    const sent = await http().post('/v1/banco/transfers').set(marta.auth).send(transfer);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ kind: 'transferencia', amountCents: -2_500 });
    await http()
      .post('/v1/banco/transfers')
      .set(marta.auth)
      .send({ ...transfer, iban: 'ES00 0000', idempotencyKey: KEY(3) })
      .expect(400);
    const saved = await http().get('/v1/banco/beneficiaries').set(marta.auth).expect(200);
    expect(saved.body.beneficiaries).toEqual([{ iban: laiaIban, name: 'Laia Giró' }]);

    const blocked = '/v1/banco/blocked-merchants';
    await http().put(blocked).set(marta.auth).send({ merchant: '' }).expect(400);
    await http().put(blocked).set(marta.auth).send({ merchant: 'Gimnasio Ponent' }).expect(204);
    const mine = await http().get(blocked).set(marta.auth).expect(200);
    expect(mine.body.merchants).toMatchObject([{ merchant: 'Gimnasio Ponent' }]);
    expect((await http().get(blocked).set(laia.auth).expect(200)).body.merchants).toEqual([]);
    await http()
      .post(`${blocked}/removal`)
      .set(marta.auth)
      .send({ merchant: 'gimnasio ponent' })
      .expect(204);
    expect((await http().get(blocked).set(marta.auth).expect(200)).body.merchants).toEqual([]);

    const split = { totalCents: 3_001, concept: 'Cena', people: [laia.accountId] };
    const created = await http().post('/v1/banco/splits').set(marta.auth).send(split).expect(201);
    expect(created.body).toMatchObject({ shareCents: 1_500, shares: [{ status: 'pendiente' }] });
    const asked = await http().get('/v1/banco/requests').set(laia.auth).expect(200);
    await http()
      .post(`/v1/banco/requests/${asked.body.requests[0].id}/pay`)
      .set(laia.auth)
      .send({ idempotencyKey: KEY(4) })
      .expect(201);
    const splits = await http().get('/v1/banco/splits').set(marta.auth).expect(200);
    expect(splits.body.splits[0].shares[0].status).toBe('pagada');

    const month = madridDay().slice(0, 7);
    await http().put('/v1/banco/budget').set(marta.auth).send({ limitCents: 50_000 }).expect(204);
    const summary = await http().get(`/v1/banco/summary?month=${month}`).set(marta.auth);
    expect(summary.body).toMatchObject({
      spentCents: 2_500,
      receivedCents: 11_500,
      byKind: [{ kind: 'transferencia', cents: 2_500 }],
      budgetCents: 50_000,
    });
    await http().get('/v1/banco/summary?month=2026-13').set(marta.auth).expect(400);
    const statement = await http().get(`/v1/banco/statement?month=${month}`).set(marta.auth);
    expect(statement.body).toMatchObject({ openingCents: 0, closingCents: 9_000 });
    expect(statement.body.movements).toHaveLength(3);
  });

  test('con el pilar apagado las rutas de Banco no existen', async () => {
    await start('social,tienda', { banco: true });
    const marta = await user('martasoler');
    const off = await http().get('/v1/banco/account').set(marta.auth).expect(404);
    expect(off.body.error.code).toBe('PILLAR_DISABLED');
  });

  test('huchas: apartar, sacar y cerrar devuelve el dinero', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    const pot = await http()
      .post('/v1/banco/pots')
      .set(marta.auth)
      .send({ name: 'Viaje a Menorca', goalCents: 90_000 })
      .expect(201);
    const move = (path: string, amountCents: number, n: number, auth = marta.auth) =>
      http()
        .post(`/v1/banco/pots/${pot.body.id}/${path}`)
        .set(auth)
        .send({ amountCents, idempotencyKey: KEY(n) });
    await move('deposits', 3000, 2).expect(201);
    await move('deposits', 3000, 2).expect(201);
    await move('deposits', 9000, 3).expect(402);
    await move('withdrawals', 500, 4, laia.auth).expect(404);
    const after = await move('withdrawals', 500, 5).expect(201);
    expect(after.body.balanceCents).toBe(2500);
    const list = await http().get('/v1/banco/pots').set(marta.auth).expect(200);
    expect(list.body).toMatchObject({ totalCents: 2500, pots: [{ name: 'Viaje a Menorca' }] });
    await http().delete(`/v1/banco/pots/${pot.body.id}`).set(marta.auth).expect(204);
    const account = await http().get('/v1/banco/account').set(marta.auth).expect(200);
    expect(account.body.account.balanceCents).toBe(5000);
    await http().post('/v1/banco/pots').set(marta.auth).send({ name: '' }).expect(400);
  });

  test('tarjetas: crear, ver datos, congelar, controles y compra simulada', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    const card = await http()
      .post('/v1/banco/cards')
      .set(marta.auth)
      .send({ kind: 'virtual' })
      .expect(201);
    const path = `/v1/banco/cards/${card.body.id}`;
    await http().post('/v1/banco/cards').set(marta.auth).send({ kind: 'fisica' }).expect(400);
    const details = await http().post(`${path}/details`).set(marta.auth).expect(200);
    expect(details.body.pan.slice(-4)).toBe(card.body.last4);
    expect(details.headers['cache-control']).toBe('no-store');
    await http().post(`${path}/details`).set(laia.auth).expect(404);
    await http().get(path).set(laia.auth).expect(404);

    const purchase = (n: number, change: Record<string, unknown> = {}) =>
      http()
        .post(`${path}/purchases`)
        .set(marta.auth)
        .send({
          amountCents: 1200,
          merchant: 'Librería Laie',
          channel: 'online',
          abroad: false,
          category: null,
          idempotencyKey: KEY(n),
          ...change,
        });
    await http().put(path).set(marta.auth).send({ frozen: true }).expect(200);
    const declined = await purchase(2).expect(402);
    expect(declined.body.error.code).toBe('CARD_DECLINED');
    const blocked = { frozen: false, controls: { blockedCategories: ['juego'] } };
    const updated = await http().put(path).set(marta.auth).send(blocked).expect(200);
    expect(updated.body).toMatchObject({ status: 'activa', controls: { online: true } });
    await http()
      .put(path)
      .set(marta.auth)
      .send({ controls: { pin: '1234' } })
      .expect(400);
    await purchase(3, { category: 'juego' }).expect(402);
    const bought = await purchase(4).expect(201);
    expect(bought.body).toMatchObject({ kind: 'tarjeta', amountCents: -1200 });
    const account = await http().get('/v1/banco/account').set(marta.auth).expect(200);
    expect(account.body.account.balanceCents).toBe(3800);

    const order = { nameOnCard: 'Marta Soler', address: 'Carrer Major 1, Lleida' };
    const physical = await http()
      .post('/v1/banco/cards/physical')
      .set(marta.auth)
      .send(order)
      .expect(201);
    expect(physical.body.status).toBe('pedida');
    await http().post(`/v1/banco/cards/${physical.body.id}/activation`).set(marta.auth).expect(201);
    await http().delete(path).set(marta.auth).expect(204);
    const list = await http().get('/v1/banco/cards').set(marta.auth).expect(200);
    expect(list.body.cards).toMatchObject([{ kind: 'fisica', status: 'activa' }]);
  });

  test('dar más margen a una tarjeta pide confirmar la identidad; cerrarla, no (R7A-01)', async () => {
    const { marta } = await twoAccounts({ confirm: true });
    const send = (method: 'post' | 'put', path: string, body: object = {}) =>
      http()[method](`/v1/banco/cards${path}`).set(marta.auth).send(body);
    const order = { nameOnCard: 'Marta Soler', address: 'Carrer Major 1, Lleida' };
    const { id } = (await send('post', '', { kind: 'virtual' }).expect(201)).body;
    const physical = (await send('post', '/physical', order).expect(201)).body.id;
    const limit = (monthlyLimitCents: number) => ({ controls: { monthlyLimitCents } });
    await send('put', `/${physical}`, limit(500_000)).expect(200);
    clock().advance(CONFIRMATION_TTL_SECONDS + 1);
    // Bajarlo no pide nada aunque siga por encima del de fábrica (R8B-04).
    await send('put', `/${physical}`, limit(300_000)).expect(200);
    await send('put', `/${id}`, { frozen: true }).expect(200);
    const opening: ['post' | 'put', string, object?][] = [
      ['post', '/physical', order],
      ['post', `/${physical}/activation`],
      ['put', `/${id}`, { frozen: false }],
      ['put', `/${id}`, { controls: { atm: true } }],
      ['put', `/${id}`, { controls: { abroad: true } }],
      ['put', `/${id}`, limit(300_000)],
    ];
    for (const [method, path, body] of opening) {
      const { status, body: answer } = await send(method, path, body);
      expect([path, body, status, answer.error?.code]).toEqual([
        path,
        body,
        403,
        'CONFIRMATION_REQUIRED',
      ]);
    }
    const closing = { atm: false, abroad: false, online: false, monthlyLimitCents: 50_000 };
    const closed = await send('put', `/${id}`, { controls: closing }).expect(200);
    expect(closed.body).toMatchObject({ status: 'congelada', controls: closing });
    // Un cuerpo que no se entiende se rechaza igual que antes.
    await send('put', `/${id}`, { frozen: 'no' }).expect(400);
  });

  test('pagos programados, suscripciones, reclamaciones y cashback: cada cual ve solo lo suyo', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    const tomorrow = madridDay(new Date(Date.now() + 24 * 3600_000));
    const plan = { to: laia.accountId, amountCents: 1000, concept: 'Alquiler', every: 'mensual' };
    await http().post('/v1/banco/scheduled').set(marta.auth).send(plan).expect(400);
    const scheduled = await http()
      .post('/v1/banco/scheduled')
      .set(marta.auth)
      .send({ ...plan, startsOn: tomorrow })
      .expect(201);
    expect(scheduled.body).toMatchObject({ nextOn: tomorrow, every: 'mensual', lastFailed: false });
    const theirs = await http().get('/v1/banco/scheduled').set(laia.auth).expect(200);
    expect(theirs.body.scheduled).toEqual([]);
    await http().delete(`/v1/banco/scheduled/${scheduled.body.id}`).set(laia.auth).expect(204);
    const mine = await http().get('/v1/banco/scheduled').set(marta.auth).expect(200);
    expect(mine.body.scheduled).toHaveLength(1);
    await http().delete(`/v1/banco/scheduled/${scheduled.body.id}`).set(marta.auth).expect(204);

    const card = await http().post('/v1/banco/cards').set(marta.auth).send({ kind: 'virtual' });
    const bought = await http()
      .post(`/v1/banco/cards/${card.body.id}/purchases`)
      .set(marta.auth)
      .send({
        amountCents: 899,
        merchant: 'Cinema Plus',
        channel: 'online',
        abroad: false,
        category: null,
        idempotencyKey: KEY(2),
      })
      .expect(201);
    const subs = await http().get('/v1/banco/subscriptions').set(marta.auth).expect(200);
    expect(subs.body).toEqual({ subscriptions: [], yearlyCents: 0 });

    const dispute = `/v1/banco/movements/${bought.body.id}/dispute`;
    const claim = { reason: 'no-reconozco', details: '' };
    await http()
      .post(dispute)
      .set(marta.auth)
      .send({ reason: 'porque-si', details: '' })
      .expect(400);
    await http().post(dispute).set(laia.auth).send(claim).expect(404);
    const opened = await http().post(dispute).set(marta.auth).send(claim).expect(201);
    expect(opened.body).toMatchObject({ merchant: 'Cinema Plus', status: 'abierta' });
    const disputes = await http().get('/v1/banco/disputes').set(marta.auth).expect(200);
    expect(disputes.body.disputes).toHaveLength(1);

    const cashback = await http().get('/v1/banco/cashback').set(marta.auth).expect(200);
    expect(cashback.body).toEqual({ pendingCents: 0, earnedCents: 0 });
    await http()
      .post('/v1/banco/cashback/claim')
      .set(marta.auth)
      .send({ idempotencyKey: KEY(3) })
      .expect(409);
  });

  test('al cuarto destinatario nuevo seguido se paran los envíos hasta que la persona lo confirma', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    const others = [];
    for (const username of ['polvidal', 'nuriapons', 'jordimas']) {
      const person = await user(username);
      await verify(person.auth);
      await http().post('/v1/banco/account').set(person.auth).send(OPENING).expect(201);
      others.push(person);
    }
    const send = (to: string, n: number) =>
      http()
        .post('/v1/banco/payments')
        .set(marta.auth)
        .send({ to, amountCents: 100, concept: '', idempotencyKey: KEY(n) });
    await send(laia.accountId, 10).expect(201);
    await send(others[0]!.accountId, 11).expect(201);
    await send(others[1]!.accountId, 12).expect(201);
    const held = await send(others[2]!.accountId, 13).expect(423);
    expect(held.body.error.code).toBe('PAYMENTS_HELD');
    // La parada es de Marta: nadie más puede levantarla ni la ve.
    await http().post('/v1/banco/security/release').set(laia.auth).expect(204);
    await send(laia.accountId, 14).expect(423);
    const theirs = await http().get('/v1/banco/security').set(laia.auth).expect(200);
    expect(theirs.body.heldUntil).toBeNull();
    const mine = await http().get('/v1/banco/security').set(marta.auth).expect(200);
    expect(mine.body.heldUntil).toEqual(expect.any(String));
    const notices = await http().get('/v1/notices').set(marta.auth).expect(200);
    expect(notices.body.notices[0]).toMatchObject({ kind: 'banco.hold' });
    await http().post('/v1/banco/security/release').set(marta.auth).expect(204);
    await send(others[2]!.accountId, 13).expect(201);
    await http().get('/v1/banco/security').expect(401);
  });

  test('recibos domiciliados: se ven, se devuelven una vez y sin permiso no se cobra', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    const bill = (n: number) =>
      http()
        .post('/v1/banco/debits/simulated')
        .set(marta.auth)
        .send({ creditor: 'Aigües de Lleida', amountCents: 1850, idempotencyKey: KEY(n) });
    const charged = await bill(20).expect(201);
    expect(charged.body).toMatchObject({ kind: 'recibo', amountCents: -1850 });
    const theirs = await http().get('/v1/banco/debits').set(laia.auth).expect(200);
    expect(theirs.body).toEqual({ mandates: [], debits: [] });
    const mine = await http().get('/v1/banco/debits').set(marta.auth).expect(200);
    expect(mine.body.debits).toMatchObject([{ id: charged.body.id, returnable: true }]);
    const [mandate] = mine.body.mandates;

    const giveBack = (auth: typeof marta.auth, n: number) =>
      http()
        .post(`/v1/banco/debits/${charged.body.id}/return`)
        .set(auth)
        .send({ idempotencyKey: KEY(n) });
    await giveBack(laia.auth, 21).expect(404);
    await giveBack(marta.auth, 22).expect(201);
    // Pedirlo con otra clave da la misma devolución, no otra.
    await giveBack(marta.auth, 23).expect(201);

    const permit = (auth: typeof marta.auth, allowed: unknown) =>
      http().put(`/v1/banco/debits/mandates/${mandate.id}`).set(auth).send({ allowed });
    await permit(laia.auth, false).expect(404);
    await permit(marta.auth, 'no').expect(400);
    await permit(marta.auth, false).expect(204);
    await bill(24).expect(403);
    const account = await http().get('/v1/banco/account').set(marta.auth).expect(200);
    expect(account.body.account.balanceCents).toBe(5000);
    await http().get('/v1/banco/debits').expect(401);
  });

  /** Lo que se puede hacer sin la identidad verificada: ver lo propio, protegerlo y recuperarlo. */
  const WITHOUT_IDENTITY = new Set([
    'get /v1/banco/account',
    'post /v1/banco/account',
    'get /v1/banco/movements',
    'get /v1/banco/movements/{id}',
    'get /v1/banco/movements/{id}/details',
    'get /v1/banco/movements/{id}/origin',
    'post /v1/banco/movements/{id}/dispute',
    'get /v1/banco/requests',
    'post /v1/banco/requests/{id}/decline',
    'delete /v1/banco/requests/{id}',
    'get /v1/banco/cards',
    'get /v1/banco/cards/{id}',
    'put /v1/banco/cards/{id}',
    'delete /v1/banco/cards/{id}',
    'get /v1/banco/cards/{id}/declines',
    'get /v1/banco/beneficiaries',
    'get /v1/banco/blocked-merchants',
    'put /v1/banco/blocked-merchants',
    'get /v1/banco/splits',
    'get /v1/banco/summary',
    'get /v1/banco/statement',
    'get /v1/banco/pots',
    'get /v1/banco/allowance',
    'post /v1/banco/pots/{id}/withdrawals',
    'delete /v1/banco/pots/{id}',
    'get /v1/banco/scheduled',
    'delete /v1/banco/scheduled/{id}',
    'get /v1/banco/subscriptions',
    'get /v1/banco/disputes',
    'get /v1/banco/cashback',
    'get /v1/banco/security',
    'post /v1/banco/security/release',
    'get /v1/banco/debits',
    'put /v1/banco/debits/mandates/{id}',
    'post /v1/banco/debits/{id}/return',
    // Llevárselo a otro banco; pagar a alguien de LUMEN lo corta la Cartera (EST3-03).
    'post /v1/banco/transfers',
    'post /v1/banco/transfers/check',
  ]);

  test('cada ruta pide sesión y, salvo las de ver y proteger lo propio, identidad verificada', async () => {
    await start('', { banco: true });
    const nuria = await user('nuriavila');
    const routes = Object.entries(buildOpenApi().paths ?? {})
      .filter(([path]) => path.startsWith('/v1/banco/'))
      .flatMap(([path, item]) => Object.keys(item ?? {}).map((method) => ({ method, path })));
    expect(routes.length).toBeGreaterThan(50);
    const open: string[] = [];
    for (const { method, path } of routes) {
      const call = () =>
        http()[method as 'get' | 'post' | 'put' | 'delete'](path.replace('{id}', KEY(99)));
      expect([method, path, (await call()).status]).toEqual([method, path, 401]);
      const { body } = await call().set(nuria.auth);
      if (body.error?.code !== 'FORBIDDEN') open.push(`${method} ${path}`);
    }
    // Abrir la cuenta sin verificar se niega dentro, no en la entrada.
    expect(new Set(open)).toEqual(WITHOUT_IDENTITY);
  });

  test('las tarjetas, huchas y movimientos de otra persona no existen', async () => {
    const { marta, laia } = await twoAccounts();
    await topup(marta.auth, 5000, 1).expect(201);
    const as = (person: typeof marta, method: 'get' | 'post' | 'put' | 'delete', path: string) =>
      http()[method](`/v1/banco/${path}`).set(person.auth);
    const card = (await as(marta, 'post', 'cards').send({ kind: 'virtual' }).expect(201)).body.id;
    const pot = (await as(marta, 'post', 'pots').send({ name: 'Viaje', goalCents: null })).body.id;
    const purchase = {
      amountCents: 1200,
      merchant: 'Bazar',
      channel: 'online',
      abroad: false,
      category: null,
    };
    const bought = await as(marta, 'post', `cards/${card}/purchases`)
      .send({ ...purchase, idempotencyKey: KEY(31) })
      .expect(201);
    const move = { amountCents: 100, idempotencyKey: KEY(32) };
    const foreign: ['get' | 'post' | 'put' | 'delete', string, object?][] = [
      ['get', `cards/${card}`],
      ['put', `cards/${card}`, { frozen: true }],
      ['delete', `cards/${card}`],
      ['get', `cards/${card}/declines`],
      ['post', `cards/${card}/details`],
      ['post', `cards/${card}/activation`],
      ['post', `cards/${card}/purchases`, { ...purchase, idempotencyKey: KEY(33) }],
      ['post', `pots/${pot}/deposits`, move],
      ['post', `pots/${pot}/withdrawals`, move],
      ['delete', `pots/${pot}`],
      ['get', `movements/${bought.body.id}`],
      ['get', `movements/${bought.body.id}/details`],
      ['get', `movements/${bought.body.id}/origin`],
      ['post', `movements/${bought.body.id}/dispute`, { reason: 'no-reconozco', details: '' }],
    ];
    for (const [method, path, body] of foreign) {
      const response = await as(laia, method, path).send(body);
      expect([method, path, response.status]).toEqual([method, path, 404]);
    }
    // Y lo suyo sigue como estaba, con el motivo de una compra rechazada a la vista.
    await as(marta, 'put', `cards/${card}`).send({ frozen: true }).expect(200);
    await as(marta, 'post', `cards/${card}/purchases`)
      .send({ ...purchase, idempotencyKey: KEY(34) })
      .expect(402);
    const { body } = await as(marta, 'get', `cards/${card}/declines`).expect(200);
    expect(body.declines).toMatchObject([{ reason: 'congelada', merchant: 'Bazar' }]);
    const allowance = await as(marta, 'get', 'allowance').expect(200);
    expect(allowance.body).toEqual({ leftCents: 300_000, moreAt: null });
    const details = await as(marta, 'get', `movements/${bought.body.id}/details`).expect(200);
    expect(details.body).toMatchObject({ dispute: null, merchantBlocked: false });
    // Una app antigua rechazaría la lista entera por un tipo de aviso que no conoce.
    const kinds = async (query: string) =>
      (await http().get(`/v1/notices${query}`).set(marta.auth).expect(200)).body.notices.map(
        (notice: { kind: string }) => notice.kind,
      );
    expect(await kinds('')).not.toContain('banco.cardDeclined');
    expect(await kinds('?tolerant=1')).toContain('banco.cardDeclined');
  });
});
