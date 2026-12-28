import { citasAppHarness } from '../testing/citas-app';

describe('LUMEN Plus e invitaciones (NUC-21, TRV-13)', () => {
  const { start, http, user, verify, clock } = citasAppHarness();

  test('Plus Total da Premium en Citas con una compra confirmada en el servidor', async () => {
    await start();
    const marta = await user('martasoler');
    const free = await http().get('/v1/plus').set(marta.auth).expect(200);
    expect(free.body).toMatchObject({ tier: 'gratis', trialAvailable: true });
    const forged = { platform: 'ios', receipt: 'simulado:lumen.plus.mensual' };
    await http()
      .post('/v1/plus')
      .set(marta.auth)
      .send({ tier: 'total', purchase: forged })
      .expect(400);
    const bought = await http()
      .post('/v1/plus')
      .set(marta.auth)
      .send({
        tier: 'total',
        purchase: { platform: 'ios', receipt: 'simulado:lumen.total.mensual' },
      })
      .expect(200);
    expect(bought.body).toMatchObject({ tier: 'total', trial: true });
    const citas = await http().get('/v1/citas/status').set(marta.auth).expect(200);
    expect(citas.body).toMatchObject({ plan: 'premium', planFromPlus: true });
    const cancelled = await http().post('/v1/plus/cancel').set(marta.auth).expect(200);
    expect(cancelled.body).toMatchObject({ tier: 'total', renewsAt: null });
  });

  test('quien se registra con tu código cuenta como invitación al verificarse', async () => {
    await start();
    const marta = await user('martasoler');
    clock().advance(1);
    const jordi = await user('jordimas');
    await http()
      .post('/v1/invitations/accept')
      .set(jordi.auth)
      .send({ code: 'martasoler' })
      .expect(204);
    await http()
      .post('/v1/invitations/accept')
      .set(jordi.auth)
      .send({ code: 'martasoler' })
      .expect(409);
    await verify(jordi.auth);
    const mine = await http().get('/v1/invitations').set(marta.auth).expect(200);
    expect(mine.body).toMatchObject({
      code: 'martasoler',
      invitations: [{ profile: { username: 'jordimas' }, status: 'verificada', rewardCents: 500 }],
    });
  });
});
