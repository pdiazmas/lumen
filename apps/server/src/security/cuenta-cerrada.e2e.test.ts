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
].sort();

describe('cuenta cerrada por moderación (DSA art. 17 y 20, RGPD art. 15 y 17)', () => {
  const { start, http, user, staffAuth, service } = citasAppHarness();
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

  test('entra a leer el motivo, reclamar, pedir ayuda y llevarse o borrar sus datos', async () => {
    await start('', { moderation: true, support: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    await http()
      .post('/v1/reports')
      .set(marta.auth)
      .send({ accountId: laia.accountId, reason: 'suplantacion', block: false })
      .expect(201);
    const mod = await staffAuth('moderacion');
    const { cases } = (await http().get('/v1/admin/moderation/cases').set(mod).expect(200)).body;
    await http()
      .post(`/v1/admin/moderation/cases/${cases[0].id}/decision`)
      .set(mod)
      .send(CLOSING)
      .expect(204);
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
