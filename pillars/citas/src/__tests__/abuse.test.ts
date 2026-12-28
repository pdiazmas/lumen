import { randomUUID } from 'node:crypto';
import {
  contactDetailIn,
  datingName,
  hasContactDetails,
  LikeRequestSchema,
} from '@lumen/contracts';
import { LIKES_PER_DAY } from '../likes';
import { likes, likeUses } from '../schema';
import { createDatingProfile, PEOPLE, setupDaters, noneHeld } from '../testing';

const { marta, laia, jordi } = PEOPLE;
const DAY_MS = 24 * 3600_000;
const LLEIDA = { lat: 41.6, lon: 0.6 };
/** A unos 45 km. */
const PUEBLO = { lat: 42, lon: 0.6 };
/** La cuenta con la que vuelve quien borró la de Jordi. */
const AGAIN = '01900000-0000-7000-8000-00000000000a';
const THIRD = '01900000-0000-7000-8000-00000000000c';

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
  const comeBackAs = (id: string) => {
    env.identity.accounts.delete(AGAIN);
    env.identity.digests.delete(AGAIN);
    env.identity.add(id, 'jordi3', 'Jordi');
    env.identity.digests.set(id, ['huella']);
  };
  const jordiAgain = (id = AGAIN) =>
    createDatingProfile(env.citas, id, { gender: 'hombre', birthDate: '1997-07-07' });

  test.each([
    ['denunciado', async () => report(marta, await env.idOf(jordi))],
    ['bloqueado', async () => env.identity.block(marta, jordi)],
  ])('quien fue %s sigue sin ver a esa persona, y al resto sí', async (_, apart) => {
    await apart();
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
    expect(await env.citas.profiles.status(AGAIN)).toMatchObject({
      removed: true,
      removedBefore: true,
    });
    // Un teléfono puede cambiar de manos: la que viene de otra cuenta caduca.
    env.clock.offsetMs += 366 * DAY_MS;
    await env.citas.purgeExpired(noneHeld);
    expect((await env.citas.profiles.status(AGAIN)).removed).toBe(false);
  });

  test('irse otra vez no alarga la retirada heredada', async () => {
    await env.citas.moderation.remove('perfil', jordi);
    await comeBack();
    await env.citas.profiles.status(AGAIN);
    const { inheritedUntil } = await env.citas.profiles.forStaff(AGAIN);
    env.clock.offsetMs += 200 * DAY_MS;
    await env.citas.purgeAccount(AGAIN);
    comeBackAs(THIRD);
    await env.citas.profiles.status(THIRD);
    expect((await env.citas.profiles.forStaff(THIRD)).inheritedUntil).toBe(inheritedUntil);
  });

  test('al volver a entrar ya se dice, aunque no llegue a rellenar el perfil', async () => {
    await env.citas.moderation.remove('perfil', jordi);
    await comeBack();
    expect((await env.citas.profiles.status(AGAIN)).removedBefore).toBe(true);
    // Si el equipo la decide sobre la cuenta nueva, ya no caduca.
    await env.citas.moderation.remove('perfil', AGAIN);
    expect(await env.citas.profiles.status(AGAIN)).toMatchObject({
      removed: true,
      removedBefore: false,
    });
  });

  test('soporte levanta la retirada heredada, nunca una decidida sobre esta cuenta (INT-05)', async () => {
    await env.citas.moderation.remove('perfil', jordi);
    await expect(env.citas.removals.liftInherited(jordi)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await comeBack();
    await env.citas.profiles.status(AGAIN);
    expect((await env.citas.profiles.forStaff(AGAIN)).inheritedUntil).toEqual(expect.any(String));
    await env.citas.removals.liftInherited(AGAIN);
    expect((await env.citas.profiles.status(AGAIN)).removed).toBe(false);
  });

  test('borrar la cuenta dos veces no borra lo que se recordaba', async () => {
    await report(marta, await env.idOf(jordi));
    await env.citas.moderation.remove('perfil', jordi);
    await comeBack();
    // Se va otra vez sin haber abierto Citas, y una baja repetida tampoco cambia nada.
    await env.citas.purgeAccount(AGAIN);
    await env.citas.purgeAccount(AGAIN);
    comeBackAs(THIRD);
    expect((await env.citas.profiles.status(THIRD)).removed).toBe(true);
    await env.citas.moderation.restore('perfil', THIRD);
    await jordiAgain(THIRD);
    expect(await env.discovered(THIRD)).toEqual([laia]);
  });

  test('volver con uno de los contactos trae lo mismo, y con el otro también (FIN-01)', async () => {
    await env.citas.moderation.remove('perfil', jordi);
    env.identity.digests.set(jordi, ['correo', 'telefono']);
    await env.citas.purgeAccount(jordi);
    env.identity.add(AGAIN, 'jordi2', 'Jordi');
    env.identity.digests.set(AGAIN, ['telefono']);
    expect((await env.citas.profiles.status(AGAIN)).removed).toBe(true);
    // De esa cuenta queda la edad y el género de aquel perfil, un mes.
    const keys = (await env.db.query.traces.findMany()).map(({ key }) => key);
    expect(keys.sort()).toEqual([AGAIN, 'correo']);
    env.identity.add(THIRD, 'jordi3', 'Jordi');
    env.identity.digests.set(THIRD, ['correo']);
    expect((await env.citas.profiles.status(THIRD)).removed).toBe(true);
  });

  test('abrir Citas mientras se borra la cuenta no gasta lo que se recuerda (FIN-02)', async () => {
    await report(marta, await env.idOf(jordi));
    env.identity.digests.set(jordi, ['huella']);
    await env.citas.purgeAccount(jordi);
    await env.citas.profiles.status(jordi);
    await env.citas.purgeAccount(jordi);
    env.identity.accounts.delete(jordi);
    env.identity.digests.delete(jordi);
    comeBackAs(AGAIN);
    await jordiAgain();
    expect(await env.discovered(AGAIN)).toEqual([laia]);
  });

  test('borrar la cuenta y volver no da más likes ni destacados (FIN-03)', async () => {
    await env.like(jordi, marta, { superlike: true });
    await comeBack();
    await jordiAgain();
    await expect(env.like(AGAIN, laia, { superlike: true })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(await env.db.select().from(likeUses)).toMatchObject([{ accountId: AGAIN }]);
    // Si no hay nada más que recordar, a la semana se olvida.
    await env.citas.purgeAccount(AGAIN);
    env.clock.offsetMs += 8 * DAY_MS;
    await env.citas.purgeExpired(noneHeld);
    expect(await env.db.query.traces.findMany()).toEqual([]);
  });

  test('si se van las dos personas, al volver siguen separadas', async () => {
    const MARTA_AGAIN = '01900000-0000-7000-8000-00000000000b';
    env.identity.digests.set(marta, ['de marta']);
    await report(marta, await env.idOf(jordi));
    await comeBack();
    await env.citas.purgeAccount(marta);
    env.identity.accounts.delete(marta);
    env.identity.digests.delete(marta);
    await jordiAgain();
    env.identity.add(MARTA_AGAIN, 'marta2', 'Marta');
    env.identity.digests.set(MARTA_AGAIN, ['de marta']);
    await createDatingProfile(env.citas, MARTA_AGAIN);
    // Al entrar en Citas se busca si ya ha vuelto alguien de quien estaba separado.
    await env.citas.profiles.status(AGAIN);
    expect(await env.discovered(AGAIN)).toEqual([laia]);
    expect(await env.discovered(MARTA_AGAIN)).toEqual([laia]);
  });

  test.each([
    ['quien denunció', marta, jordi],
    ['quien fue denunciado', jordi, marta],
  ])(
    'si las dos borran la cuenta y %s se fue antes, vuelven ya separadas',
    async (_, first, last) => {
      const gone = [first, last];
      const digest = (id: string) => [`de ${id}`];
      for (const id of gone) env.identity.digests.set(id, digest(id));
      await report(marta, await env.idOf(jordi));
      for (const id of gone) {
        await env.citas.purgeAccount(id);
        env.identity.accounts.delete(id);
        env.identity.digests.delete(id);
      }
      // Vuelven en el mismo orden, y quien vuelve antes no abre Citas otra vez.
      const back = [AGAIN, '01900000-0000-7000-8000-00000000000b'];
      for (const [i, id] of back.entries()) {
        env.identity.add(id, `vuelve${i}`, 'Vuelve');
        env.identity.digests.set(id, digest(gone[i]!));
        const { former } = await env.citas.profiles.status(id);
        await createDatingProfile(env.citas, id, former ?? {});
      }
      expect(await env.discovered(back[0]!)).toEqual([laia]);
      expect(await env.discovered(back[1]!)).toEqual([laia]);
    },
  );

  test('sin nada pendiente no se recuerda nada, y lo demás caduca al año', async () => {
    await comeBack();
    expect(await env.db.query.traces.findMany()).toEqual([]);
    env.identity.digests.set(laia, ['otra']);
    await report(marta, await env.idOf(laia));
    await env.citas.purgeAccount(laia);
    expect(await env.db.query.traces.findMany()).toHaveLength(1);
    env.clock.offsetMs += 366 * DAY_MS;
    await env.citas.purgeExpired(noneHeld);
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
  await expect(
    createDatingProfile(env.citas, jordi, { ...same, gender: 'mujer' }),
  ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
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

/** Likes ya dados a gente nueva. */
const spent = (times: number, usedAt: Date) =>
  env.db
    .insert(likeUses)
    .values(Array.from({ length: times }, () => ({ id: randomUUID(), accountId: marta, usedAt })));

test('hay un tope de likes al día, que no cuenta para contestar', async () => {
  await spent(LIKES_PER_DAY, env.clock.now());
  await expect(env.like(marta, laia)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  await env.like(jordi, marta);
  expect((await env.like(marta, jordi)).match).toBe(true);
  env.clock.offsetMs += DAY_MS + 1000;
  expect((await env.like(marta, laia)).match).toBe(false);
  // Lo de ayer ya no cuenta y se borra.
  await env.citas.purgeExpired(noneHeld);
  expect(await env.db.select().from(likeUses)).toHaveLength(1);
});

test('borrar y rehacer el perfil no da más likes (REG-01)', async () => {
  await spent(LIKES_PER_DAY - 1, env.clock.now());
  await env.like(marta, laia);
  await env.citas.profiles.remove(marta);
  await createDatingProfile(env.citas, marta);
  await expect(env.like(marta, laia)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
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
  ['insta: laia.giro', true],
  ['ig laiagiro_99', true],
  ['Mi telegram: laiagiro', true],
  ['Búscame,@laiagiro', true],
  ['laia@correo.example', true],
  ['linktr.ee/laia', true],
  ['wa.me/34612', true],
  ['612/34/56/78', true],
  ['6 1 2 · 3 4 5 · 6 7 8', true],
  ['GB82 WEST 1234 5698 7654 32', true],
  ['Vivo en Lleida.Me gusta el mar', false],
  ['Programo en ASP.NET', false],
  ['Abro de 9:30 a 14:00 y de 16:30 a 20:00', false],
  ['Viajes: 2015, 2017, 2019 y 2022', false],
  ['Fan de UB40 desde los noventa y tantos', false],
  ['Dejé Instagram en 2019', false],
  ['Hola a tod@s', false],
  ['Nací en 1998 y viví en Lleida del 2015 al 2019', false],
  ['Mercado, vermut y siesta. Y playa', false],
  ['Trabajo de 9.00 a 18.30', false],
])('«%s»: datos de contacto %s', (comment, found) => {
  expect(hasContactDetails(comment)).toBe(found);
  const request = { targetId: marta, item: null, comment, superlike: false };
  expect(LikeRequestSchema.safeParse(request).success).toBe(!found);
});

test('dice qué trozo hay que quitar', () => {
  expect(contactDetailIn('Abro a las 9:30. Llama al 612 34 56 78, porfa')).toBe('612 34 56 78,');
  expect(contactDetailIn('Mira mifoto.com y dime')).toBe('mifoto.com');
});

test('un usuario puesto como nombre no se enseña en Citas', async () => {
  expect(['Laia Giró', '@laiagiro', 'insta: laia.giro', ' ', null].map(datingName)).toEqual([
    'Laia',
    null,
    null,
    null,
    null,
  ]);
});

test('con los dos topes gastados, la espera no dice quién te ha dado like (FIN-05)', async () => {
  await env.like(marta, laia, { superlike: true });
  await spent(LIKES_PER_DAY, env.clock.now());
  env.identity.add(PEOPLE.aina, 'ainapons', 'Aina Pons');
  await createDatingProfile(env.citas, PEOPLE.aina);
  await env.like(jordi, marta);
  const waits = [jordi, PEOPLE.aina].map((id) =>
    env.like(marta, id, { superlike: true }).catch((e: { retryAfter?: number }) => e.retryAfter),
  );
  const [known, unknown] = (await Promise.all(waits)) as number[];
  expect(Math.abs(known! - unknown!)).toBeLessThan(5);
});

test('contestar a quien ya te ha dado like no alarga la espera del siguiente (CIT-07)', async () => {
  const ago = (hours: number) => new Date(env.clock.now().getTime() - hours * 3600_000);
  await spent(1, ago(20));
  await spent(LIKES_PER_DAY - 1, ago(1));
  const like = { likerId: laia, targetId: marta, superlike: false, createdAt: ago(3) };
  await env.db.insert(likes).values(like);
  await env.like(marta, laia);
  // Faltan 4 horas para que venza el primero de los que cuentan, no 23.
  const refused: { retryAfter?: number } = await env.like(marta, jordi).catch((e) => e);
  expect(refused.retryAfter).toBeGreaterThan(3 * 3600);
  expect(refused.retryAfter).toBeLessThan(5 * 3600);
});

test('quien ya te ha dado like sale aunque esté lejos', async () => {
  await env.prefs(marta, { maxDistanceKm: 10 });
  await env.prefs(jordi, { maxDistanceKm: 160 });
  await env.citas.locate(marta, LLEIDA);
  await env.citas.locate(jordi, PUEBLO);
  expect(await env.discovered(marta)).not.toContain(jordi);
  await env.like(jordi, marta);
  expect(await env.discovered(marta)).toContain(jordi);
});
