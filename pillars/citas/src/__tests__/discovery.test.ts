import { LumenError } from '@lumen/contracts';
import { createDatingProfile, PEOPLE, setupCitasWithPeople } from '../testing';

const { marta, laia, jordi, aina } = PEOPLE;
const LLEIDA = { lat: 41.6176, lon: 0.62 };
const BARCELONA = { lat: 41.3874, lon: 2.1686 };

let env: Awaited<ReturnType<typeof setupCitasWithPeople>>;
const ids = async (viewer: string) =>
  (await env.citas.discovery.discover(viewer)).cards.map((c) => c.profile.accountId);
const preferences = {
  interestedIn: ['mujer' as const, 'hombre' as const, 'no-binario' as const],
  ageMin: 18,
  ageMax: 99,
  maxDistanceKm: 160,
  expandRange: false,
};

beforeEach(async () => {
  env = await setupCitasWithPeople();
  env.clock.offsetMs = Date.UTC(2026, 11, 20) - Date.now();
  await createDatingProfile(env.citas, marta);
  await createDatingProfile(env.citas, laia, { birthDate: '1998-02-01' });
  await createDatingProfile(env.citas, jordi, { gender: 'hombre', birthDate: '1997-07-07' });
});
afterEach(() => env.close());

describe('Descubrir (CIT-05)', () => {
  test('sugiere perfiles verificados que encajan en los dos sentidos, nunca el propio', async () => {
    const { cards, superlikesLeft } = await env.citas.discovery.discover(marta);
    expect(cards.map((c) => c.profile.accountId).sort()).toEqual([laia, jordi].sort());
    expect(cards[0]).toMatchObject({ distanceKm: null, profile: { own: false, birthDate: null } });
    expect(superlikesLeft).toBe(1);
    env.identity.add(laia, 'laiagiro', 'Laia Giró', false);
    expect(await ids(marta)).toEqual([jordi]);
  });

  test('sin perfil propio no hay Descubrir', async () => {
    await expect(env.citas.discovery.discover(aina)).rejects.toEqual(new LumenError('NOT_FOUND'));
  });

  test('respeta género y edad de las dos personas (CIT-34)', async () => {
    await env.citas.setPreferences(marta, { ...preferences, interestedIn: ['hombre'] });
    expect(await ids(marta)).toEqual([jordi]);
    await env.citas.setPreferences(jordi, { ...preferences, interestedIn: ['hombre'] });
    expect(await ids(marta)).toEqual([]);
    await env.citas.setPreferences(laia, { ...preferences, ageMin: 30 });
    expect(await ids(jordi)).toEqual([]);
  });

  test('calcula la distancia aproximada y filtra por la máxima; si se acaban, amplía', async () => {
    await env.citas.locate(marta, LLEIDA);
    await env.citas.locate(laia, BARCELONA);
    await env.citas.locate(jordi, { lat: 41.62, lon: 0.63 });
    await env.citas.setPreferences(marta, preferences);
    await env.citas.setPreferences(laia, preferences);
    const { cards } = await env.citas.discovery.discover(marta);
    expect(cards.find((c) => c.profile.accountId === laia)?.distanceKm).toBe(132);
    expect(cards.find((c) => c.profile.accountId === jordi)?.distanceKm).toBe(1);
    await env.citas.setPreferences(marta, { ...preferences, maxDistanceKm: 30 });
    expect(await ids(marta)).toEqual([jordi]);
    await env.citas.likes.pass(marta, jordi);
    expect(await ids(marta)).toEqual([]);
    await env.citas.setPreferences(marta, { ...preferences, maxDistanceKm: 70, expandRange: true });
    expect(await ids(marta)).toEqual([laia]);
  });

  test('sin perfiles bloqueados', async () => {
    env.identity.block(laia, marta);
    expect(await ids(marta)).toEqual([jordi]);
  });
});

describe('Likes (CIT-06, CIT-07)', () => {
  test('dar like o pasar quita el perfil de Descubrir; el like mutuo es match', async () => {
    expect(
      await env.citas.likes.like(marta, {
        targetId: laia,
        item: null,
        comment: null,
        superlike: false,
      }),
    ).toEqual({ match: false, superlikesLeft: 1 });
    await env.citas.likes.pass(marta, jordi);
    expect(await ids(marta)).toEqual([]);
    const back = await env.citas.likes.like(laia, {
      targetId: marta,
      item: { kind: 'respuesta', prompt: 'domingo' },
      comment: 'A mí también me encanta el vermut',
      superlike: false,
    });
    expect(back.match).toBe(true);
  });

  test('el like va a una foto o respuesta del perfil, nunca al propio ni a quien no se ve', async () => {
    const invalid = new LumenError('VALIDATION_FAILED');
    const like = { item: null, comment: null, superlike: false };
    const { photos } = await env.citas.profiles.view(marta, laia);
    await expect(
      env.citas.likes.like(marta, {
        ...like,
        targetId: laia,
        item: { kind: 'foto', mediaId: photos[0]! },
      }),
    ).resolves.toMatchObject({ match: false });
    await expect(
      env.citas.likes.like(marta, {
        ...like,
        targetId: jordi,
        item: { kind: 'respuesta', prompt: 'viaje' },
      }),
    ).rejects.toEqual(invalid);
    await expect(env.citas.likes.like(marta, { ...like, targetId: marta })).rejects.toEqual(
      invalid,
    );
    await expect(env.citas.likes.like(marta, { ...like, targetId: aina })).rejects.toEqual(
      new LumenError('NOT_FOUND'),
    );
  });

  test('un like destacado gratis por semana', async () => {
    const superlike = { item: null, comment: null, superlike: true };
    expect(await env.citas.likes.like(marta, { ...superlike, targetId: laia })).toMatchObject({
      superlikesLeft: 0,
    });
    await expect(env.citas.likes.like(marta, { ...superlike, targetId: jordi })).rejects.toEqual(
      new LumenError('RATE_LIMITED'),
    );
    env.clock.offsetMs += 7 * 24 * 3600_000 + 1000;
    expect(await env.citas.likes.superlikesLeft(marta)).toBe(1);
  });

  test('bloquear o borrar la cuenta borra los likes', async () => {
    const like = { item: null, comment: null, superlike: false };
    await env.citas.likes.like(marta, { ...like, targetId: laia });
    await env.citas.onBlocked(laia, marta);
    expect(await env.citas.likes.liked(marta, laia)).toBe(false);
    await env.citas.likes.like(marta, { ...like, targetId: jordi });
    await env.citas.purgeAccount(jordi);
    expect(await env.citas.likes.liked(marta, jordi)).toBe(false);
  });
});
