import { buyPlan, createDatingProfile, PEOPLE, setupDaters, noneHeld } from '../testing';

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
    await env.citas.flag(laia, 'like', 'Te voy a encontrar');
    const { recorded } = await env.citas.moderation.evidence('perfil', laia, []);
    expect(recorded).toMatchObject([{ text: 'Te voy a encontrar' }]);
    // Lo mismo con el perfil: editarlo después no borra lo que abrió el caso (INT-02).
    await env.citas.flag(laia, 'perfil', 'Insulto que ya no está');
    const { text } = await env.citas.moderation.evidence('perfil', laia, []);
    expect(text).toContain('Insulto que ya no está');
    expect(text).toContain('Mercado, vermut y siesta');
    expect(await env.citas.exportAccount(laia)).toMatchObject({ reports: [] });
    expect(await env.citas.moderation.evidence('perfil', marta, [])).toMatchObject({
      recorded: [],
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

describe('planes con una medida, y al dejarlos (CIT-30)', () => {
  test('a quien no puede ver a nadie no se le cobra, pero sí puede dejarlo (INT-08)', async () => {
    await env.citas.plans.change(marta, buyPlan('plus'));
    env.identity.restricted.add(marta);
    const denied = { code: 'FORBIDDEN' };
    await expect(env.citas.plans.change(marta, buyPlan('premium'))).rejects.toMatchObject(denied);
    await env.citas.plans.change(marta, buyPlan('gratis'));
    env.identity.restricted.delete(marta);
    await env.citas.moderation.remove('perfil', marta);
    await expect(env.citas.plans.change(marta, buyPlan('plus'))).rejects.toMatchObject(denied);
  });

  test('soporte ve el plan también después de dejarlo, durante un año (INT-06)', async () => {
    expect(await env.citas.profiles.forStaff(marta)).toEqual({ plan: null, inheritedUntil: null });
    await env.citas.plans.change(marta, buyPlan('plus'));
    await env.citas.plans.leave(marta);
    expect((await env.citas.profiles.forStaff(marta)).plan).toEqual({
      plan: 'plus',
      since: expect.any(String),
      leftAt: expect.any(String),
    });
    expect(await env.citas.profiles.status(marta)).toMatchObject({ plan: 'gratis' });
    env.clock.offsetMs += 366 * DAY_MS;
    await env.citas.purgeExpired(noneHeld);
    expect((await env.citas.profiles.forStaff(marta)).plan).toBeNull();
  });
});

test('quien lleva un mes sin abrir Citas no sale a gente nueva hasta que vuelve (MEJ-07)', async () => {
  env.clock.offsetMs += 31 * DAY_MS;
  expect(await env.discovered(marta)).toEqual([]);
  await env.citas.profiles.enter(laia);
  expect(await env.discovered(marta)).toEqual([laia]);
  // A quien le dio like sí se le puede contestar.
  await env.like(jordi, marta);
  expect((await env.discovered(marta)).sort()).toEqual([laia, jordi].sort());
});

test('un destacado enseña su mensaje en Descubrir; un me gusta normal ni se nombra (MEJ-01)', async () => {
  await env.like(laia, marta, { comment: '¿Un vermut?', superlike: true });
  await env.like(jordi, marta, { comment: 'Hola' });
  const { cards } = await env.citas.discovery.discover(marta);
  expect(cards.map(({ superlike, liked }) => ({ superlike, liked }))).toEqual([
    { superlike: true, liked: { item: null, comment: '¿Un vermut?' } },
    { superlike: false, liked: null },
  ]);
});

test('quien te ha dado like sale aunque solo encaje al ampliar y aún queden otros (MEJ-03)', async () => {
  // Laia tiene 28: fuera del rango de Marta, pero dentro al ampliarlo. Jordi, de 29, encaja.
  await env.prefs(marta, { ageMin: 29, ageMax: 40, expandRange: true });
  expect(await env.discovered(marta)).toEqual([jordi]);
  await env.like(laia, marta);
  expect(await env.discovered(marta)).toEqual([laia, jordi]);
});

test('quien busca amistad filtra por amistad sin plan (MEJ-11)', async () => {
  const friends = { intention: 'amistad' as const };
  await createDatingProfile(env.citas, marta, friends);
  await createDatingProfile(env.citas, jordi, {
    gender: 'hombre',
    birthDate: '1997-07-07',
    ...friends,
  });
  await env.prefs(marta, { intentions: ['amistad'] });
  expect(await env.discovered(marta)).toEqual([jordi]);
  // Cualquier otro filtro sigue siendo de pago.
  await env.prefs(marta, { intentions: ['pareja'] });
  expect((await env.discovered(marta)).sort()).toEqual([laia, jordi].sort());
});

test('más allá del último tramo se dice que está lejos, no que no se sabe (MEJ-10)', async () => {
  await env.citas.locate(marta, { lat: 41.6, lon: 0.6 });
  await env.citas.locate(laia, { lat: 28.1, lon: -15.4 });
  await env.like(laia, marta);
  const [card] = (await env.citas.discovery.discover(marta)).cards;
  expect(card).toMatchObject({ distanceKm: null, far: true });
});

test('«solo amistad» no se queda guardado al pasar a buscar otra cosa sin plan (AVI-14)', async () => {
  const stored = async () => (await env.citas.preferences.stored(marta))?.intentions;
  await createDatingProfile(env.citas, marta, { intention: 'amistad' });
  await env.prefs(marta, { intentions: ['amistad'] });
  await createDatingProfile(env.citas, marta, { intention: 'amistad', job: 'Actriz' });
  expect(await stored()).toEqual(['amistad']);
  await createDatingProfile(env.citas, marta, { intention: 'pareja' });
  expect(await stored()).toEqual([]);
});
