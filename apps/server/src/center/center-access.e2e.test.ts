import { createDatingProfile, profileIdOf } from '@lumen/citas/testing';
import { NOTIFICATION_DEFAULTS, type Notice, type Pillar } from '@lumen/contracts';
import { citasAppHarness } from '../testing/citas-app';
import { CenterController, type PillarSource } from './center.controller';

test('sin la edad verificada, Banco, Citas y Trabajo no asoman en los avisos (NUC-06)', async () => {
  const source = (pillar: Pillar | null, kind: Notice['kind']): PillarSource => {
    const topic = kind.split('.')[0] as Notice['topic'];
    const at = '2026-12-21T10:00:00.000Z';
    const notice = { id: kind, topic, kind, actors: [], others: 0, ref: null, detail: null, at };
    return { pillar, source: { topic, notices: async () => [notice] } };
  };
  const seen = async (verified: boolean) => {
    const identity = {
      directory: { profiles: async () => [{ verified }] },
      notificationPrefs: { get: async () => NOTIFICATION_DEFAULTS, seenAt: async () => null },
    };
    const sources = [
      source(null, 'seguridad.session'),
      source('banco', 'banco.payment'),
      source('citas', 'citas.match'),
      source('trabajo', 'trabajo.status'),
      source('social', 'social.like'),
    ];
    const flags = { isPillarEnabled: () => true };
    const center = new CenterController(identity as never, sources, flags as never);
    const { notices } = await center.notices({ accountId: 'a', sessionId: 's' } as never, {});
    return notices.map(({ topic }) => topic).sort();
  };
  expect(await seen(false)).toEqual(['seguridad', 'social']);
  expect(await seen(true)).toEqual(['banco', 'citas', 'seguridad', 'social', 'trabajo']);
});

describe('Inicio y centro de avisos: lo que no se comprobaba', () => {
  const { start, http, user, verify, citas } = citasAppHarness();
  const like = { item: null, comment: null, superlike: false };

  test('lo que llega mientras se lee el centro sigue sin ver: se marca hasta lo enseñado', async () => {
    await start();
    const [marta, laia] = [await user('martasoler'), await user('laiagiro')];
    for (const person of [marta, laia]) {
      await verify(person.auth);
      await createDatingProfile(citas(), person.accountId);
    }
    await citas().likes.like(laia.accountId, {
      targetId: await profileIdOf(citas(), marta.accountId),
      ...like,
    });
    await citas().likes.like(marta.accountId, {
      targetId: await profileIdOf(citas(), laia.accountId),
      ...like,
    });
    const unread = async () =>
      (await http().get('/v1/notices').set(marta.auth).expect(200)).body.unread;
    const [shown] = (await http().get('/v1/notices').set(marta.auth).expect(200)).body.notices;
    const see = (until: string) =>
      http().post('/v1/notices/seen').set(marta.auth).send({ until }).expect(204);
    // La app había leído antes de que llegara el match.
    await see(new Date(Date.parse(shown.at) - 1_000).toISOString());
    expect(await unread()).toBe(1);
    await see(shown.at);
    expect(await unread()).toBe(0);
  });
});
