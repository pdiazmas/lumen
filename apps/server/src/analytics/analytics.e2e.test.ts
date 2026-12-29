import { citasAppHarness } from '../testing/citas-app';

describe('analítica con consentimiento (TRV-12)', () => {
  const { start, http, user, staffAuth } = citasAppHarness();
  const events = { events: [{ name: 'pilar.abierto', area: 'citas' }] };

  test('un fallo de la app llega al panel solo con consentimiento, y sin sitio para textos', async () => {
    await start('', { moderation: true, analytics: true });
    const marta = await user('martasoler');
    const crash = {
      kind: 'TypeError',
      screen: 'mensajes/[id]',
      fatal: true,
      platform: 'ios',
      contract: 1,
      frames: ['pintar main.jsbundle:1:234'],
    };
    const send = (body: object) => http().post('/v1/events/crash').set(marta.auth).send(body);
    const seen = async () =>
      (
        await http()
          .get('/v1/admin/platform/status')
          .set(await staffAuth())
          .expect(200)
      ).body.crashes;
    await send(crash).expect(204);
    expect(await seen()).toEqual([]);
    await http()
      .put('/v1/consents')
      .set(marta.auth)
      .send({ decisions: [{ purpose: 'analytics', granted: true }] })
      .expect(200);
    await send(crash).expect(204);
    expect(await seen()).toMatchObject([{ ...crash, count: 1 }]);
    await send({ ...crash, message: 'lo que escribía' }).expect(400);
    await send({ ...crash, frames: ['¿Quedamos, Laia?'] }).expect(400);
  });

  test('sin consentimiento se descarta; con él se cuenta sin la cuenta', async () => {
    await start('', { moderation: true, analytics: true });
    const marta = await user('martasoler');
    await http().post('/v1/events').set(marta.auth).send(events).expect(204);
    await http()
      .put('/v1/consents')
      .set(marta.auth)
      .send({ decisions: [{ purpose: 'analytics', granted: true }] })
      .expect(200);
    await http().post('/v1/events').set(marta.auth).send(events).expect(204);
    await http()
      .post('/v1/events')
      .set(marta.auth)
      .send({ events: [{ name: 'texto libre', area: 'citas' }] })
      .expect(400);

    const usage = await http()
      .get('/v1/admin/platform/usage')
      .set(await staffAuth())
      .expect(200);
    expect(usage.body).toMatchObject([{ name: 'pilar.abierto', area: 'citas', count: 1 }]);
    expect(JSON.stringify(usage.body)).not.toContain(marta.accountId);
  });
});
