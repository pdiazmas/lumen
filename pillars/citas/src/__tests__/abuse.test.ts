import { hasContactDetails, LikeRequestSchema } from '@lumen/contracts';
import { LIKES_PER_DAY } from '../likes';
import { likes } from '../schema';
import { createDatingProfile, PEOPLE, setupDaters } from '../testing';

const { marta, laia, jordi } = PEOPLE;
const DAY_MS = 24 * 3600_000;
const LLEIDA = { lat: 41.6, lon: 0.6 };
/** A unos 45 km. */
const PUEBLO = { lat: 42, lon: 0.6 };
/** La cuenta con la que vuelve quien borró la de Jordi. */
const AGAIN = '01900000-0000-7000-8000-00000000000a';

let env: Awaited<ReturnType<typeof setupDaters>>;
beforeEach(async () => {
  env = await setupDaters();
});
afterEach(() => env.close());

const report = (from: string, targetId: string) =>
  env.citas.safety.report(from, { targetId, reason: 'mensajes', details: null, messages: [] });

test('la ubicación que cuenta para los demás cambia una vez al día como mucho (CIT-34)', async () => {
  await env.citas.profiles.remove(jordi);
  await env.prefs(marta, { maxDistanceKm: 10 });
  await env.prefs(laia, { maxDistanceKm: 160 });
  await env.citas.locate(marta, LLEIDA);
  await env.citas.locate(laia, LLEIDA);
  // Laia se va: quien pregunta a menudo no se entera del momento.
  await env.citas.locate(laia, PUEBLO);
  expect(await env.discovered(marta)).toEqual([laia]);
  env.clock.offsetMs += DAY_MS;
  await env.citas.locate(laia, PUEBLO);
  expect(await env.discovered(marta)).toEqual([]);
  // Dejar de compartirla la quita al momento.
  await env.citas.profiles.mode.write(laia, { location: 'nobody' });
  expect((await env.citas.profiles.row(laia))?.shownLat).toBeNull();
});

describe('irse y volver no sirve para volver a escribir a nadie (CIT-24)', () => {
  const comeBack = async () => {
    env.identity.digests.set(jordi, ['huella']);
    await env.citas.purgeAccount(jordi);
    env.identity.accounts.delete(jordi);
    env.identity.add(AGAIN, 'jordi2', 'Jordi');
    env.identity.digests.set(AGAIN, ['huella']);
  };
  const jordiAgain = () => createDatingProfile(env.citas, AGAIN, { gender: 'hombre' });

  test('quien fue denunciado o bloqueado sigue sin ver a esas personas, y al resto sí', async () => {
    await report(marta, await env.idOf(jordi));
    await comeBack();
    await jordiAgain();
    expect(await env.discovered(AGAIN)).toEqual([laia]);
    expect(await env.discovered(marta)).toEqual([laia]);
    await expect(env.like(AGAIN, marta)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('la retirada también vuelve con la persona', async () => {
    await env.citas.moderation.remove('perfil', jordi);
    await comeBack();
    await expect(jordiAgain()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await env.citas.profiles.status(AGAIN)).removed).toBe(true);
  });

  test('sin nada pendiente no se recuerda nada, y lo demás caduca al año', async () => {
    await comeBack();
    expect(await env.db.query.traces.findMany()).toEqual([]);
    env.identity.digests.set(laia, ['otra']);
    await report(marta, await env.idOf(laia));
    await env.citas.purgeAccount(laia);
    expect(await env.db.query.traces.findMany()).toHaveLength(1);
    env.clock.offsetMs += 366 * DAY_MS;
    await env.citas.purgeExpired();
    expect(await env.db.query.traces.findMany()).toEqual([]);
  });
});

test('rehacer el perfil no cambia la edad ni el género; el género se corrige una vez al mes', async () => {
  await env.citas.profiles.remove(jordi);
  expect((await env.citas.profiles.status(jordi)).former).toEqual({
    birthDate: '1997-07-07',
    gender: 'hombre',
  });
  await expect(createDatingProfile(env.citas, jordi)).rejects.toMatchObject({
    code: 'VALIDATION_FAILED',
  });
  const same = { birthDate: '1997-07-07' };
  await createDatingProfile(env.citas, jordi, { ...same, gender: 'hombre' });
  await createDatingProfile(env.citas, jordi, { ...same, gender: 'no-binario' });
  await expect(
    createDatingProfile(env.citas, jordi, { ...same, gender: 'mujer' }),
  ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  env.clock.offsetMs += 30 * DAY_MS;
  await expect(
    createDatingProfile(env.citas, jordi, { ...same, gender: 'mujer' }),
  ).resolves.toMatchObject({ gender: 'mujer' });
});

test('la copia de datos no delata por ausencia a quien ha denunciado (NUC-17)', async () => {
  await report(laia, await env.idOf(marta));
  const ids = [await env.idOf(laia), await env.idOf(jordi)];
  for (const targetId of ids) await env.citas.likes.pass(marta, targetId);
  const { passes } = (await env.citas.exportAccount(marta)) as unknown as {
    passes: { targetId: string }[];
  };
  expect(passes.map((p) => p.targetId).sort()).toEqual([...ids].sort());
});

test('hay un tope de likes al día, que no cuenta para contestar', async () => {
  const createdAt = env.clock.now();
  await env.db.insert(likes).values(
    Array.from({ length: LIKES_PER_DAY }, (_, i) => ({
      likerId: marta,
      targetId: `01900000-0000-7000-9000-${String(i).padStart(12, '0')}`,
      superlike: false,
      createdAt,
    })),
  );
  await expect(env.like(marta, laia)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  await env.like(jordi, marta);
  expect((await env.like(marta, jordi)).match).toBe(true);
  env.clock.offsetMs += DAY_MS + 1000;
  expect((await env.like(marta, laia)).match).toBe(false);
});

test('el equipo ve el nombre, la edad y el género que declara (TRV-07)', async () => {
  const evidence = await env.citas.moderation.evidence('perfil', jordi, []);
  expect(evidence.about).toBe('Jordi Mas, 29 años, hombre');
});

test.each([
  ['Escríbeme al 612 34 56 78', true],
  ['+34 612-345-678', true],
  ['Más fotos en mifoto.com', true],
  ['https://t.me/laia', true],
  ['ES91 2100 0418 4502 0005 1332', true],
  ['Búscame: @laia.giro', true],
  ['Nací en 1998 y viví en Lleida del 2015 al 2019', false],
  ['Mercado, vermut y siesta. Y playa', false],
  ['Trabajo de 9.00 a 18.30', false],
])('«%s»: datos de contacto %s', (comment, found) => {
  expect(hasContactDetails(comment)).toBe(found);
  const request = { targetId: marta, item: null, comment, superlike: false };
  expect(LikeRequestSchema.safeParse(request).success).toBe(!found);
});
