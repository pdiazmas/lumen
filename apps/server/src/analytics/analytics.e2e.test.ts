import { enrollMember } from '@lumen/staff/testing';
import { citasAppHarness } from '../testing/citas-app';

describe('analítica con consentimiento (TRV-12)', () => {
  const { start, http, user, staff } = citasAppHarness();
  const events = { events: [{ name: 'pilar.abierto', area: 'citas' }] };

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

    const boss = await enrollMember(staff(), await staff().keys.bootstrapInvite('Rosa F.'));
    const usage = await http()
      .get('/v1/admin/platform/usage')
      .set({ Authorization: `Bearer ${boss.token}` })
      .expect(200);
    expect(usage.body).toMatchObject([{ name: 'pilar.abierto', area: 'citas', count: 1 }]);
    expect(JSON.stringify(usage.body)).not.toContain(marta.accountId);
  });
});
