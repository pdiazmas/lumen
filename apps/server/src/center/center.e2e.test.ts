import { createDatingProfile, profileIdOf } from '@lumen/citas/testing';
import { citasAppHarness } from '../testing/citas-app';

describe('Inicio y centro de avisos (TRV-02, TRV-04)', () => {
  const { start, http, user, verify, citas } = citasAppHarness();

  /** Marta y Laia con perfil de Citas y match entre las dos. */
  async function matched() {
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    for (const person of [marta, laia]) {
      await verify(person.auth);
      await createDatingProfile(citas(), person.accountId);
    }
    const like = { item: null, comment: null, superlike: false };
    await citas().likes.like(laia.accountId, {
      targetId: await profileIdOf(citas(), marta.accountId),
      ...like,
    });
    await citas().likes.like(marta.accountId, {
      targetId: await profileIdOf(citas(), laia.accountId),
      ...like,
    });
    return { marta, laia };
  }

  test('junta los avisos de los pilares, cuenta los no vistos y los marca al abrir', async () => {
    await start();
    const { marta } = await matched();
    const before = await http().get('/v1/notices').set(marta.auth).expect(200);
    expect(before.body.notices).toMatchObject([
      { kind: 'citas.match', actors: [{ username: 'laiagiro' }] },
    ]);
    expect(before.body.unread).toBe(1);
    await http().post('/v1/notices/seen').set(marta.auth).expect(204);
    const home = await http().get('/v1/home').set(marta.auth).expect(200);
    expect(home.body).toMatchObject({ items: [{ kind: 'citas.matches', count: 1 }], unread: 0 });
  });

  test('un pilar apagado no aporta avisos ni sale en Inicio', async () => {
    await start('social');
    const { marta } = await matched();
    expect((await http().get('/v1/notices').set(marta.auth).expect(200)).body.notices).toEqual([]);
    expect((await http().get('/v1/home').set(marta.auth).expect(200)).body.items).toEqual([]);
  });

  test('sin sesión no hay nada', async () => {
    await start();
    await http().get('/v1/notices').expect(401);
    await http().get('/v1/home').expect(401);
  });
});
