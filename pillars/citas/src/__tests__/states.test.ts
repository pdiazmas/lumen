import { buyPlan, createDatingProfile, PEOPLE, setupDaters } from '../testing';

const { marta, laia, jordi, aina } = PEOPLE;
const DAY_MS = 24 * 3600_000;

let env: Awaited<ReturnType<typeof setupDaters>>;
beforeEach(async () => {
  env = await setupDaters();
});
afterEach(() => env.close());

const ended = async (viewer: string) => (await env.citas.matches.ended(viewer)).people;
const report = async (from: string, targetId: string) =>
  env.citas.safety.report(from, { targetId, reason: 'mensajes', details: null, messages: [] });

describe('ampliar el rango cuando se acaban los perfiles (CIT-34)', () => {
  /** Lleida, y un pueblo a unos 45 km. */
  const place = async () => {
    await env.citas.profiles.remove(jordi);
    await env.citas.locate(marta, { lat: 41.6, lon: 0.6 });
    await env.citas.locate(laia, { lat: 42, lon: 0.6 });
  };

  test('dos personas con los ajustes de serie se encuentran si las dos dejan ampliar', async () => {
    await place();
    await env.prefs(marta, { maxDistanceKm: 30, expandRange: true });
    await env.prefs(laia, { maxDistanceKm: 30, expandRange: true });
    expect(await env.discovered(marta)).toEqual([laia]);
    expect(await env.discovered(laia)).toEqual([marta]);
    await env.prefs(laia, { maxDistanceKm: 30, expandRange: false });
    expect(await env.discovered(marta)).toEqual([]);
  });

  test('también con la edad, y quien sale así se puede abrir y contestar', async () => {
    // Laia tiene 28 y Marta 27.
    await env.citas.profiles.remove(jordi);
    await env.prefs(marta, { ageMin: 30, ageMax: 40, expandRange: true });
    await env.prefs(laia, { ageMin: 29, ageMax: 40, expandRange: true });
    expect(await env.discovered(marta)).toEqual([laia]);
    expect((await env.citas.profiles.view(marta, await env.idOf(laia))).age).toBe(28);
    expect((await env.like(marta, laia)).match).toBe(false);
  });
});

test('en Descubrir sale antes quien busca lo mismo, sin quitar a nadie (CIT-02)', async () => {
  env.identity.add(aina, 'ainapons', 'Aina Pons');
  await createDatingProfile(env.citas, aina, { intention: 'nolose' });
  await createDatingProfile(env.citas, jordi, {
    gender: 'hombre',
    birthDate: '1997-07-07',
    intention: 'amistad',
  });
  expect(await env.discovered(marta)).toEqual([laia, aina, jordi]);
});

describe('denunciar siempre se puede, y separa siempre (CIT-24)', () => {
  test('quien congela su cuenta o recibe una medida sale entre quien se puede denunciar', async () => {
    await env.match(marta, laia);
    expect(await ended(marta)).toEqual([]);
    env.identity.restricted.add(laia);
    expect(await ended(marta)).toMatchObject([
      { accountId: laia, displayName: 'Laia Giró', paused: true, reported: false },
    ]);
    expect((await report(marta, laia)).filed).toBe(laia);
    expect(await ended(marta)).toMatchObject([{ accountId: laia, paused: false, reported: true }]);
  });

  test('bloquear primero y deshacer después también separa para siempre', async () => {
    await env.match(marta, laia);
    await env.citas.onBlocked(marta, laia);
    await env.citas.matches.unmatch(marta, laia);
    // El bloqueo se quita (aquí nunca llegó a la identidad) y aun así no se vuelven a ver.
    expect(await env.discovered(marta)).toEqual([jordi]);
    expect(await env.discovered(laia)).toEqual([jordi]);
  });

  test('a los 30 días deja de salir y de poderse denunciar aunque no corra la limpieza', async () => {
    await env.match(marta, laia);
    await env.citas.matches.unmatch(marta, laia);
    env.clock.offsetMs += 31 * DAY_MS;
    expect(await ended(marta)).toEqual([]);
    expect((await report(marta, laia)).filed).toBeNull();
  });

  test('un mensaje que abre un caso solo llega a quien lo revisa, y no consta como denuncia', async () => {
    await env.citas.flag(laia, 'Te voy a encontrar');
    const { messages } = await env.citas.moderation.evidence('perfil', laia, []);
    expect(messages).toMatchObject([{ text: 'Te voy a encontrar' }]);
    expect(await env.citas.exportAccount(laia)).toMatchObject({ reports: [] });
    expect(await env.citas.moderation.evidence('perfil', marta, [])).toMatchObject({
      messages: [],
    });
  });
});

describe('lo que dice el estado propio', () => {
  test('una cuenta con una medida lo sabe, en vez de creer que no hay nadie', async () => {
    expect(await env.citas.profiles.status(laia)).toMatchObject({ restricted: false });
    env.identity.restricted.add(laia);
    expect(await env.citas.profiles.status(laia)).toMatchObject({ restricted: true });
  });

  test('el plan que se paga en Citas se ve aunque LUMEN Plus dé uno mejor (NUC-21)', async () => {
    await env.citas.plans.change(marta, buyPlan('plus'));
    env.identity.plus.set(marta, 'total');
    expect(await env.citas.profiles.status(marta)).toMatchObject({
      plan: 'premium',
      planFromPlus: true,
      ownPlan: 'plus',
    });
  });
});
