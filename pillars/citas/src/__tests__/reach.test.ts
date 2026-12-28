import { LumenError } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import { citasSchema } from '../index';
import { sealJson } from '../sealing';
import { buyPlan, createDatingProfile, PEOPLE, setupDaters, noneHeld } from '../testing';

const { marta, laia, jordi, aina } = PEOPLE;
const NOT_FOUND = new LumenError('NOT_FOUND');
const VALIDATION_FAILED = new LumenError('VALIDATION_FAILED');
const WEEK_MS = 7 * 24 * 3600_000;
const LLEIDA = { lat: 41.6176, lon: 0.62 };

let env: Awaited<ReturnType<typeof setupDaters>>;
beforeEach(async () => {
  env = await setupDaters();
});
afterEach(() => env.close());

describe('a quién se llega con el id de su cuenta', () => {
  test('solo a quien saldría en Descubrir: ni el perfil, ni sus fotos, ni un like', async () => {
    const [photo] = (await env.citas.profiles.view(marta, await env.idOf(laia))).photos;
    await env.prefs(laia, { interestedIn: ['hombre'] });
    await expect(env.citas.profiles.view(marta, await env.idOf(laia))).rejects.toEqual(NOT_FOUND);
    await expect(env.citas.openMedia(marta, photo!)).rejects.toEqual(NOT_FOUND);
    await expect(env.like(marta, laia)).rejects.toEqual(NOT_FOUND);
    // El like que Laia ya ha dado sí se puede ver y contestar.
    await env.prefs(laia, {});
    await env.like(laia, marta);
    await env.prefs(laia, { interestedIn: ['hombre'] });
    expect(await env.discovered(marta)).toEqual([laia, jordi]);
    expect(await env.like(marta, laia)).toMatchObject({ match: true });
  });

  test('un match se sigue viendo en pausa, en incógnito y aunque se oculten (CIT-28)', async () => {
    await env.match(marta, laia);
    await env.visibility(laia, { paused: true, incognito: true });
    await env.citas.hidden.hidePerson(marta, laia);
    const { photos } = await env.citas.profiles.view(marta, await env.idOf(laia));
    await expect(env.citas.openMedia(marta, photos[0]!)).resolves.toBeDefined();
  });

  test('en incógnito no basta con haberle dado like', async () => {
    await env.like(marta, laia);
    await env.visibility(laia, { incognito: true });
    await expect(env.citas.profiles.view(marta, await env.idOf(laia))).rejects.toEqual(NOT_FOUND);
  });

  test('en pausa no se mira a desconocidos, pero se contesta a quien ya dio like', async () => {
    await env.like(laia, marta);
    await env.visibility(marta, { paused: true });
    await expect(env.citas.profiles.view(marta, await env.idOf(jordi))).rejects.toEqual(NOT_FOUND);
    await expect(env.like(marta, jordi)).rejects.toEqual(NOT_FOUND);
    expect(await env.like(marta, laia)).toMatchObject({ match: true });
  });

  test('un descarte de cada lado no es una separación: se puede cambiar de idea', async () => {
    await env.citas.likes.pass(marta, await env.idOf(laia));
    await env.citas.likes.pass(laia, await env.idOf(marta));
    expect(await env.discovered(marta)).toEqual([jordi]);
    await env.like(marta, laia);
    expect(await env.like(laia, marta)).toMatchObject({ match: true });
  });
});

describe('separarse es para siempre (CIT-24, CIT-38)', () => {
  test('ni un like, ni borrar el perfil y volver, ni un descarte lo deshacen', async () => {
    await env.match(marta, laia);
    await env.citas.matches.unmatch(marta, laia);
    await expect(env.like(laia, marta)).rejects.toEqual(NOT_FOUND);
    await env.citas.likes.pass(laia, await env.idOf(marta));
    await env.citas.profiles.remove(laia);
    await createDatingProfile(env.citas, laia, { birthDate: '1998-02-01' });
    expect(await env.discovered(laia)).toEqual([jordi]);
    await expect(env.like(laia, marta)).rejects.toEqual(NOT_FOUND);
    await expect(env.citas.profiles.view(marta, await env.idOf(laia))).rejects.toEqual(NOT_FOUND);
  });
});

describe('likes y descartes repetidos', () => {
  test('repetir un like no cambia nada; pasar a destacado sí, y gasta uno', async () => {
    await env.like(marta, laia, { comment: 'Hola' });
    await env.like(marta, laia, { comment: 'Otra vez' });
    const [first] = await env.db.select().from(citasSchema.likes);
    expect(first).toMatchObject({ comment: 'Hola', superlike: false });
    expect(await env.like(marta, laia, { superlike: true, comment: 'Me encantas' })).toEqual({
      match: false,
      superlikesLeft: 0,
    });
    // El reintento del mismo destacado no gasta otro ni falla.
    expect(await env.like(marta, laia, { superlike: true })).toMatchObject({ superlikesLeft: 0 });
    const [upgraded] = await env.db.select().from(citasSchema.likes);
    expect(upgraded).toMatchObject({ comment: 'Me encantas', superlike: true });
  });

  test('pasar retira un like sin contestar, nunca un match, y responde igual con cualquier cuenta', async () => {
    await env.match(marta, laia);
    await env.citas.likes.pass(marta, await env.idOf(laia));
    expect((await env.citas.matches.list(marta)).matches).toHaveLength(1);
    await env.like(marta, jordi);
    await env.citas.likes.pass(marta, await env.idOf(jordi));
    expect((await env.citas.matches.list(jordi)).likesReceived).toBe(0);
    await expect(env.citas.likes.pass(marta, await env.idOf(aina))).resolves.toBeUndefined();
    await env.visibility(jordi, { paused: true });
    await expect(env.citas.likes.pass(marta, await env.idOf(jordi))).resolves.toBeUndefined();
    await env.visibility(jordi);
    expect(await env.discovered(marta)).toEqual([]);
    await expect(env.citas.likes.pass(marta, await env.idOf(marta))).rejects.toEqual(
      VALIDATION_FAILED,
    );
  });

  test('el like a una foto pide que siga en el perfil', async () => {
    const other = (await env.citas.profiles.view(marta, await env.idOf(jordi))).photos[0]!;
    await expect(env.like(marta, laia, { item: { kind: 'foto', mediaId: other } })).rejects.toEqual(
      VALIDATION_FAILED,
    );
  });
});

describe('likes destacados (CIT-07)', () => {
  test('deshacer el match no devuelve el destacado, y dos a la vez no gastan más de los que hay', async () => {
    const results = await Promise.allSettled([
      env.like(marta, laia, { superlike: true }),
      env.like(marta, jordi, { superlike: true }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const target = results[0]!.status === 'fulfilled' ? laia : jordi;
    await env.like(target, marta);
    await env.citas.matches.unmatch(marta, target);
    expect(await env.citas.likes.superlikesLeft(marta)).toBe(0);
  });

  test('vuelven a los siete días justos y los gastados se borran', async () => {
    await env.like(marta, laia, { superlike: true });
    env.clock.offsetMs += WEEK_MS - 5000;
    expect(await env.citas.likes.superlikesLeft(marta)).toBe(0);
    env.clock.offsetMs += 10_000;
    expect(await env.citas.likes.superlikesLeft(marta)).toBe(1);
    await env.citas.purgeExpired(noneHeld);
    expect(await env.db.select().from(citasSchema.superlikeUses)).toEqual([]);
  });
});

describe('Descubrir', () => {
  test('la edad que piden las dos personas incluye los extremos', async () => {
    await env.prefs(marta, { ageMin: 28, ageMax: 28 });
    expect(await env.discovered(marta)).toEqual([laia]);
    await env.prefs(marta, { ageMin: 29, ageMax: 29 });
    expect(await env.discovered(marta)).toEqual([jordi]);
    await env.prefs(marta, {});
    await env.prefs(laia, { ageMin: 27, ageMax: 27 });
    await env.prefs(jordi, { ageMin: 18, ageMax: 26 });
    expect(await env.discovered(marta)).toEqual([laia]);
    await env.prefs(laia, { ageMin: 28 });
    expect(await env.discovered(marta)).toEqual([]);
  });

  test('la distancia máxima de la otra persona también cuenta', async () => {
    await env.citas.locate(marta, LLEIDA);
    await env.citas.locate(laia, { lat: 41.9, lon: 0.62 });
    await env.prefs(marta, {});
    await env.prefs(laia, { maxDistanceKm: 20 });
    expect(await env.discovered(marta)).toEqual([jordi]);
    await env.prefs(laia, { maxDistanceKm: 60 });
    expect((await env.discovered(marta)).sort()).toEqual([laia, jordi].sort());
  });

  test('la intención que filtra otra persona no te quita de lo que ves', async () => {
    await env.citas.plans.change(laia, buyPlan('plus'));
    await env.prefs(laia, { intentions: ['amistad'] });
    expect((await env.discovered(marta)).sort()).toEqual([laia, jordi].sort());
  });

  test('el rango abierto solo se usa cuando no encaja nadie, y si se permite', async () => {
    await env.prefs(marta, { ageMin: 28, ageMax: 28, expandRange: true });
    expect(await env.discovered(marta)).toEqual([laia]);
    await env.citas.likes.pass(marta, await env.idOf(laia));
    expect(await env.discovered(marta)).toEqual([jordi]);
    await env.prefs(marta, { ageMin: 28, ageMax: 28 });
    expect(await env.discovered(marta)).toEqual([]);
  });

  test('quien te ha dado like sale antes, y antes aún con un destacado', async () => {
    await env.like(laia, marta);
    await env.like(jordi, marta, { superlike: true });
    expect(await env.discovered(marta)).toEqual([jordi, laia]);
  });

  test('guardar el perfil sin cambios no lo adelanta', async () => {
    const { photos } = (await env.citas.profiles.status(laia)).profile!;
    const input = {
      birthDate: '1998-02-01',
      gender: 'mujer' as const,
      intention: 'pareja' as const,
      job: '',
      city: '',
      photoIds: photos,
      answers: [
        { prompt: 'domingo' as const, kind: 'texto' as const, text: 'Mercado, vermut y siesta' },
      ],
      opener: null,
    };
    expect(await env.discovered(marta)).toEqual([jordi, laia]);
    env.clock.offsetMs += 1000;
    await env.citas.profiles.save(laia, input);
    expect(await env.discovered(marta)).toEqual([jordi, laia]);
    await env.citas.profiles.save(laia, { ...input, job: 'Enfermera' });
    expect(await env.discovered(marta)).toEqual([laia, jordi]);
  });

  test('sin verificación o en pausa no se reparten tarjetas', async () => {
    env.identity.add(marta, 'martasoler', 'Marta Soler', false);
    expect(await env.discovered(marta)).toEqual([]);
  });

  test('mira más allá de la primera tanda cuando los más recientes no encajan (EST-89)', async () => {
    const [row] = (await env.db
      .select()
      .from(citasSchema.profiles)
      .where(eq(citasSchema.profiles.accountId, jordi))) as [
      typeof citasSchema.profiles.$inferSelect,
    ];
    // Cuentas dadas de baja con el perfil todavía guardado: la identidad ya no las devuelve.
    const ghosts = Array.from({ length: 320 }, (_, n) => ({
      ...row,
      id: `01900000-0000-7000-a000-${String(n).padStart(12, '0')}`,
      accountId: `01900000-0000-7000-9000-${String(n).padStart(12, '0')}`,
      updatedAt: new Date(env.clock.now().getTime() + 1000),
    }));
    await env.db.insert(citasSchema.profiles).values(
      ghosts.map((ghost) => ({
        ...ghost,
        sensitive: sealJson(env.keys.field, `citas.profile:${ghost.accountId}`, {
          gender: 'hombre',
          intention: 'pareja',
        }),
      })),
    );
    expect((await env.discovered(marta)).sort()).toEqual([laia, jordi].sort());
    // Si todas valen, salen veinte de una vez.
    for (const { accountId } of ghosts) env.identity.add(accountId, accountId);
    expect(await env.discovered(marta)).toHaveLength(20);
  });
});

describe('matches y likes recibidos', () => {
  test('salen por fecha, el más reciente primero, con lo que gustó a cada una', async () => {
    await env.match(marta, laia);
    env.clock.offsetMs += 60_000;
    await env.like(jordi, marta, { comment: 'Me ha gustado tu domingo' });
    env.clock.offsetMs += 60_000;
    await env.like(marta, jordi, {
      item: { kind: 'respuesta', prompt: 'domingo' },
      comment: 'Y a mí el tuyo',
    });
    const { matches } = await env.citas.matches.list(marta);
    expect(matches.map((m) => m.profile.accountId)).toEqual([jordi, laia]);
    expect(Date.parse(matches[0]!.matchedAt)).toBeGreaterThan(Date.parse(matches[1]!.matchedAt));
    expect(await env.citas.matches.one(marta, jordi)).toEqual(matches[0]);
    expect(matches[0]).toMatchObject({
      theirComment: 'Me ha gustado tu domingo',
      myComment: 'Y a mí el tuyo',
      myItem: { prompt: 'domingo' },
    });
    await env.like(marta, jordi);
    await expect(env.citas.matches.one(laia, jordi)).rejects.toEqual(NOT_FOUND);
  });

  test('la lista de con quién hay match no depende de si el perfil se ve ahora', async () => {
    await env.match(marta, laia);
    await env.match(marta, jordi);
    env.identity.add(laia, 'laiagiro', 'Laia Giró', false);
    await env.citas.moderation.remove('perfil', jordi);
    expect((await env.citas.matches.list(marta)).matches).toEqual([]);
    expect((await env.citas.matches.ids(marta)).accountIds.sort()).toEqual([laia, jordi].sort());
    await env.citas.matches.unmatch(marta, laia);
    expect((await env.citas.matches.ids(marta)).accountIds).toEqual([jordi]);
  });

  test('no cuentan los likes que no se pueden contestar', async () => {
    const count = async () => (await env.citas.matches.list(marta)).likesReceived;
    await env.like(laia, marta);
    expect(await count()).toBe(1);
    await env.visibility(laia, { paused: true });
    expect(await count()).toBe(0);
    expect((await env.citas.matches.received(marta)).likes).toEqual([]);
    await env.visibility(laia);
    await env.citas.hidden.hidePerson(laia, marta);
    expect(await count()).toBe(0);
    await env.citas.hidden.showPerson(laia, marta);
    await env.citas.moderation.remove('perfil', laia);
    expect(await count()).toBe(0);
    await env.citas.moderation.restore('perfil', laia);
    env.identity.block(laia, marta);
    expect(await count()).toBe(0);
  });
});
