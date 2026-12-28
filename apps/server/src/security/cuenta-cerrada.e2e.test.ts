import { DATING_PRODUCTS, simulatedReceipt } from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { IDENTITY } from '../identity/tokens';
import { ROUTES } from '../openapi';
import { citasAppHarness } from '../testing/citas-app';

const CLOSING = {
  action: 'cerrar',
  ground: 'condiciones',
  statement: 'Suplanta a otra persona con sus fotos, algo que prohíben las condiciones.',
  seen: 0,
};
const APPEAL = { text: 'Las fotos son mías: puedo enseñar los originales.' };
const DEVICE = { name: 'iPhone', platform: 'ios' as const };

/** Lo único que puede hacer quien tiene la cuenta cerrada. Abrir algo más se decide aquí. */
const OPEN_WHEN_CLOSED = [
  'get /v1/account',
  'post /v1/account/confirmation',
  'post /v1/account/confirmation/verify',
  'get /v1/account/sessions',
  'delete /v1/account/sessions/{id}',
  'post /v1/account/unfreeze',
  'get /v1/account/recovery',
  'delete /v1/account/recovery',
  'post /v1/identity-verification',
  'post /v1/identity-verification/{sessionId}/complete',
  'post /v1/privacy/export',
  'delete /v1/account',
  'get /v1/moderation',
  // Ver y cancelar la suscripción que se sigue cobrando.
  'get /v1/plus',
  'post /v1/plus/cancel',
  'post /v1/moderation/{caseId}/appeals',
  'get /v1/support/cases',
  'post /v1/support/cases',
  'get /v1/support/cases/{id}',
  'post /v1/support/cases/{id}/messages',
  // Llevarse su dinero a otro banco (EST3-03).
  'get /v1/banco/account',
  'get /v1/banco/pots',
  'get /v1/banco/allowance',
  'delete /v1/banco/pots/{id}',
  'post /v1/banco/transfers',
  'post /v1/banco/transfers/check',
  // Acordar y pagar los turnos ya hechos: sin eso no se puede borrar (NUC-14).
  'get /v1/trabajo/settlement',
  'post /v1/trabajo/contracts/{id}/cancellation',
  'put /v1/trabajo/contracts/{id}/hours',
  'post /v1/trabajo/employer/contracts/{id}/payment',
  // Acabar lo comprado y lo vendido en la Tienda, sin comprar ni vender nada nuevo (TIE-05, D-259).
  'delete /v1/tienda/orders/{id}/return',
  'get /v1/tienda/orders',
  'get /v1/tienda/orders/{id}',
  'get /v1/tienda/purchases/{key}',
  'get /v1/tienda/seller',
  'get /v1/tienda/seller/orders',
  'get /v1/tienda/seller/orders/{id}',
  'post /v1/tienda/orders/{id}/cancellation',
  'post /v1/tienda/orders/{id}/claim',
  'post /v1/tienda/orders/{id}/reception',
  'post /v1/tienda/orders/{id}/return',
  'post /v1/tienda/orders/{id}/return/shipment',
  'post /v1/tienda/seller/orders/{id}/dispute',
  'put /v1/tienda/media/photo',
  'put /v1/tienda/seller/return-address',
  'post /v1/tienda/seller/orders/{id}/rejection',
  'post /v1/tienda/seller/orders/{id}/return',
  'post /v1/tienda/seller/orders/{id}/shipment',
].sort();

describe('cuenta cerrada por moderación (DSA art. 17 y 20, RGPD art. 15 y 17)', () => {
  const { start, http, user, staffAuth, service, citas, sent } = citasAppHarness();
  const everything = {
    moderation: true,
    support: true,
    analytics: true,
    social: true,
    messaging: true,
    banco: true,
    comida: true,
    tienda: true,
    trabajo: true,
  };
  const identity = () => service<Identity>(IDENTITY);
  const signIn = async (accountId: string) => {
    const { accessToken } = await identity().sessions.open(accountId, DEVICE);
    return { Authorization: `Bearer ${accessToken}` };
  };

  /** Una denuncia que acaba con la cuenta cerrada; devuelve el caso. */
  const reportAndClose = async (reporter: Record<string, string>, accountId: string) => {
    await http()
      .post('/v1/reports')
      .set(reporter)
      .send({ accountId, reason: 'suplantacion', block: false })
      .expect(201);
    const mod = await staffAuth('moderacion');
    const { cases } = (await http().get('/v1/admin/moderation/cases').set(mod).expect(200)).body;
    await http()
      .post(`/v1/admin/moderation/cases/${cases[0].id}/decision`)
      .set(mod)
      .send(CLOSING)
      .expect(204);
    return cases[0].id as string;
  };

  test('entra a leer el motivo, reclamar, pedir ayuda y llevarse o borrar sus datos', async () => {
    await start('', { moderation: true, support: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    await reportAndClose(marta.auth, laia.accountId);
    // La sesión de antes se ha cortado; la nueva es limitada.
    await http().get('/v1/account').set(laia.auth).expect(401);
    const auth = await signIn(laia.accountId);
    expect((await http().get('/v1/account').set(auth).expect(200)).body.status).toBe('closed');
    const { decisions } = (await http().get('/v1/moderation').set(auth).expect(200)).body;
    expect(decisions).toMatchObject([
      { decision: { action: 'cerrar', statement: CLOSING.statement } },
    ]);
    await http()
      .post(`/v1/moderation/${decisions[0].caseId}/appeals`)
      .set(auth)
      .send(APPEAL)
      .expect(201);
    await http().get('/v1/support/cases').set(auth).expect(200);
    await http()
      .post('/v1/privacy/export')
      .set(auth)
      .send({ sections: ['account'] })
      .expect(200);
    await http().delete('/v1/account').set(auth).send({ confirm: true }).expect(204);
    await http().get('/v1/account').set(auth).expect(401);
  });

  test('al cerrarla deja de pagar Citas, y si se le da la razón se entera por su contacto', async () => {
    await start('', { moderation: true });
    const [marta, laia] = [await user('martasoler'), await user('laiagiro')];
    await citas().plans.change(laia.accountId, {
      plan: 'plus',
      purchase: { platform: 'ios', receipt: simulatedReceipt(DATING_PRODUCTS.plus) },
    });
    const caseId = await reportAndClose(marta.auth, laia.accountId);
    const other = await staffAuth('moderacion');
    expect(await citas().plans.plan(laia.accountId)).toBe('gratis');
    const auth = await signIn(laia.accountId);
    await http().post(`/v1/moderation/${caseId}/appeals`).set(auth).send(APPEAL).expect(201);
    const [appeal] = (await http().get('/v1/admin/moderation/appeals').set(other).expect(200)).body;
    await http()
      .post(`/v1/admin/moderation/appeals/${appeal.id}`)
      .set(other)
      .send({
        outcome: 'revocada',
        resolution: 'Tu documento demuestra que eres tú, no suplantas a nadie.',
      })
      .expect(204);
    expect((await http().get('/v1/account').set(auth).expect(200)).body.status).toBe('active');
    expect(sent().at(-1)).toMatchObject({ template: 'appeal_answered' });
  });

  test('congelada, quien ha entrado con el código no gasta los selfies de su dueño', async () => {
    await start();
    const laia = await user('laiagiro');
    await identity().secondFactor.enable(laia.accountId, { password: 'castillo-gardeny-1' });
    await http().post('/v1/account/freeze').set(laia.auth).expect(204);
    const thief = await signIn(laia.accountId);
    const attempt = async (auth: Record<string, string>) =>
      (await http().post('/v1/identity-verification').set(auth)).status;
    let last = 0;
    for (let i = 0; i < 11; i++) last = await attempt(thief);
    expect(last).toBe(429);
    expect(await attempt(laia.auth)).not.toBe(429);
  });

  test('todo lo demás del contrato le contesta que está cerrada', async () => {
    await start('', everything);
    const laia = await user('laiagiro');
    await identity().staff.close(laia.accountId);
    const auth = await signIn(laia.accountId);
    const open: string[] = [];
    const routes = ROUTES.filter((route) => route.auth === true);
    expect(routes.length).toBeGreaterThan(100);
    for (const { method, path } of routes) {
      const url = path.replace(/\{\w+\}/g, '00000000-0000-7000-8000-000000000000');
      const { body } = await http()[method](url).set(auth);
      if (body?.error?.code !== 'ACCOUNT_CLOSED') open.push(`${method} ${path}`);
    }
    expect(open.sort()).toEqual(OPEN_WHEN_CLOSED);
  });

  test('congelada y cerrada: lee el motivo y pide ayuda, pero sus datos esperan a reactivarla', async () => {
    await start('', { moderation: true, support: true });
    const laia = await user('laiagiro');
    await identity().secondFactor.enable(laia.accountId, { password: 'castillo-gardeny-1' });
    await http().post('/v1/account/freeze').set(laia.auth).expect(204);
    await http().get('/v1/moderation').set(laia.auth).expect(200);
    await identity().staff.close(laia.accountId);
    const auth = await signIn(laia.accountId);
    await http().get('/v1/moderation').set(auth).expect(200);
    await http().get('/v1/support/cases').set(auth).expect(200);
    await http()
      .post('/v1/privacy/export')
      .set(auth)
      .send({ sections: ['account'] })
      .expect(423);
    await http().delete('/v1/account').set(auth).send({ confirm: true }).expect(423);
  });
});
