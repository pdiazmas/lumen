import { eq } from 'drizzle-orm';
import { Readable } from 'node:stream';
import { citasSchema as s } from '../index';
import { buyPlan, createDatingProfile, PEOPLE, setupDaters, noneHeld } from '../testing';

/** Reglas que se podían romper en una línea sin que fallara ninguna prueba (auditoría, ronda 8). */
const { marta, laia, jordi } = PEOPLE;
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;
const YOUNG = '01900000-0000-7000-8000-00000000000a';

let env: Awaited<ReturnType<typeof setupDaters>>;
beforeEach(async () => {
  env = await setupDaters();
});
afterEach(() => env.close());

const report = async (from: string, target: string) =>
  env.citas.safety.report(from, {
    targetId: await env.idOf(target),
    reason: 'mensajes',
    details: null,
    messages: [],
  });
/** Laia cambia sus tres fotos; las de antes se quedan sin usar. */
const changePhotos = async () => {
  const [old] = (await env.citas.profiles.row(laia))!.photoIds;
  await createDatingProfile(env.citas, laia, { birthDate: '1998-02-01' });
  return old!;
};
const photo = async (id: string) =>
  (await env.db.select().from(s.media).where(eq(s.media.id, id)))[0];
/** Espera a que algo que nadie espera (la limpieza de fotos) haya pasado. */
async function until(done: () => Promise<boolean>) {
  while (!(await done())) await new Promise((resolve) => setTimeout(resolve, 10));
}

test('una denuncia que llega a la vez que el like lo impide (CIT-24)', async () => {
  const { profiles } = env.citas;
  const reachable = profiles.reachable.bind(profiles);
  jest.spyOn(profiles, 'reachable').mockImplementation(async (viewer, other) => {
    const visible = await reachable(viewer, other);
    await report(laia, marta);
    return visible;
  });
  await expect(env.like(marta, laia)).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('quien cumple 18 hoy ya sale (CIT-03)', async () => {
  env.identity.add(YOUNG, 'nora', 'Nora');
  await env.prefs(marta, { ageMin: 18, ageMax: 18 });
  await createDatingProfile(env.citas, YOUNG, { birthDate: '2008-12-20' });
  await env.prefs(YOUNG, {});
  expect(await env.discovered(marta)).toEqual([YOUNG]);
});

test('moverse durante el día no cambia la distancia ni a quién se sale (CIT-34)', async () => {
  const LLEIDA = { lat: 41.6, lon: 0.6 };
  await env.citas.profiles.remove(jordi);
  await env.prefs(laia, { maxDistanceKm: 10 });
  await env.prefs(marta, {});
  await env.citas.locate(marta, LLEIDA);
  await env.citas.locate(laia, LLEIDA);
  env.clock.offsetMs += 23 * HOUR_MS;
  // A unos 45 km.
  await env.citas.locate(laia, { lat: 42, lon: 0.6 });
  expect((await env.citas.discovery.discover(marta)).cards).toMatchObject([{ distanceKm: 5 }]);
});

test('la copia de los datos no dice la cuenta de quien ya no tiene perfil (NUC-17)', async () => {
  await report(marta, jordi);
  await env.citas.profiles.remove(jordi);
  expect(JSON.stringify(await env.citas.exportAccount(marta))).not.toContain(jordi);
});

describe('planes (CIT-30)', () => {
  test('dejar Premium quita la prioridad, y volver a pagar la devuelve', async () => {
    const { plans } = env.citas;
    await plans.change(marta, buyPlan('premium'));
    await plans.leave(marta);
    expect(await plans.prioritized([marta])).toEqual(new Set());
    await plans.change(marta, buyPlan('premium'));
    expect(await plans.plan(marta)).toBe('premium');
    expect(await plans.prioritized([marta])).toEqual(new Set([marta]));
  });

  test('el año para reclamar cuenta desde que se deja, no desde que se compra', async () => {
    await env.citas.plans.change(marta, buyPlan('plus'));
    env.clock.offsetMs += 400 * DAY_MS;
    await env.citas.plans.leave(marta);
    await env.citas.purgeExpired(noneHeld);
    expect(await env.citas.plans.forStaff(marta)).toMatchObject({ plan: 'plus' });
  });
});

describe('fotos quitadas', () => {
  test('una marcada para borrar que vuelve a usarse se puede volver a guardar (VOL-03)', async () => {
    const { photoIds } = (await env.citas.profiles.row(laia))!;
    await env.db
      .update(s.media)
      .set({ removingAt: env.clock.now() })
      .where(eq(s.media.id, photoIds[0]!));
    await env.citas.purgeOrphans();
    await expect(
      createDatingProfile(env.citas, laia, { birthDate: '1998-02-01', job: 'Otra', photoIds }),
    ).resolves.toMatchObject({ photos: photoIds });
  });

  test('mientras se borra no sale en la copia de los datos', async () => {
    jest.spyOn(env.blobs, 'delete').mockReturnValue(new Promise(() => undefined));
    const old = await changePhotos();
    await until(async () => !!(await photo(old))?.removingAt);
    expect(JSON.stringify(await env.citas.exportAccount(laia))).not.toContain(old);
  });

  test('si el almacén falla se avisa, y se reintenta sin esperar un día', async () => {
    const down = jest.spyOn(env.blobs, 'delete').mockRejectedValue(new Error('caído'));
    const old = await changePhotos();
    await until(async () => env.warnings.length > 0);
    expect(env.warnings).toEqual(['Citas: han quedado archivos por borrar']);
    down.mockRestore();
    await env.citas.purgeOrphans();
    expect(await photo(old)).toBeUndefined();
  });
});

describe('lo cifrado de una persona no se abre como de otra (SEC-15)', () => {
  test('sus preferencias', async () => {
    await env.prefs(marta, {});
    await env.prefs(laia, {});
    await damagePreferences(laia);
    expect(await env.citas.preferences.stored(laia)).toBeNull();
    expect(env.warnings).toHaveLength(1);
  });

  test('sus fotos', async () => {
    const [one, two] = (await env.citas.profiles.row(marta))!.photoIds;
    const chunks: Buffer[] = [];
    for await (const chunk of await env.blobs.get(`citas/media/${one}`)) chunks.push(chunk);
    const sealed = Buffer.concat(chunks);
    await env.blobs.put(`citas/media/${two}`, Readable.from([sealed]), sealed.length);
    await expect(env.citas.openMedia(marta, two!)).rejects.toThrow();
  });

  test('las pruebas de una denuncia', async () => {
    await report(marta, laia);
    await report(laia, jordi);
    const [first, second] = await env.db.select().from(s.reports);
    await env.db
      .update(s.reports)
      .set({ evidence: first!.evidence })
      .where(eq(s.reports.id, second!.id));
    await expect(
      env.citas.moderation.evidence('perfil', second!.targetId!, [second!.id]),
    ).rejects.toThrow();
  });

  test('lo que dejó al borrar su perfil', async () => {
    await env.citas.profiles.remove(jordi);
    await env.citas.profiles.remove(laia);
    const [left] = await env.db.select().from(s.traces).where(eq(s.traces.key, jordi));
    await env.db.update(s.traces).set({ sealed: left!.sealed }).where(eq(s.traces.key, laia));
    await expect(env.citas.profiles.status(laia)).rejects.toThrow();
  });
});

/** Le pone lo cifrado de Marta, que no se puede abrir como suyo. */
async function damagePreferences(accountId: string) {
  const [mine] = await env.db
    .select()
    .from(s.preferences)
    .where(eq(s.preferences.accountId, marta));
  await env.db
    .update(s.preferences)
    .set({ sensitive: mine!.sensitive })
    .where(eq(s.preferences.accountId, accountId));
}

async function damageProfile(accountId: string) {
  const [stored] = await env.db.select().from(s.profiles).where(eq(s.profiles.accountId, marta));
  await env.db
    .update(s.profiles)
    .set({ sensitive: stored!.sensitive })
    .where(eq(s.profiles.accountId, accountId));
}

describe('una fila dañada no rompe nada más (VOL-08)', () => {
  test('con unas preferencias ilegibles, los demás siguen descubriendo y esa persona no sale', async () => {
    for (const person of [marta, laia, jordi]) await env.prefs(person, {});
    await damagePreferences(laia);
    expect(await env.discovered(marta)).toEqual([jordi]);
    await expect(env.citas.profiles.view(marta, await env.idOf(laia))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(env.warnings).toContain('Citas: hay unas preferencias que no se pueden descifrar');
  });

  test('un perfil ilegible se puede denunciar, revisar y borrar', async () => {
    const id = await env.idOf(laia);
    await damageProfile(laia);
    const { id: filed } = await env.citas.safety.report(marta, {
      targetId: id,
      reason: 'estafa',
      details: 'Pide dinero',
      messages: [],
    });
    expect(await env.citas.moderation.evidence('perfil', laia, [filed])).toMatchObject({
      told: ['Pide dinero'],
      text: null,
    });
    await env.citas.profiles.remove(laia);
    expect((await env.citas.profiles.status(laia)).profile).toBeNull();
  });

  test('para su dueña es como no tenerlo: lo vuelve a crear, y nada más falla (REG-04)', async () => {
    const id = await env.idOf(laia);
    await env.citas.locate(laia, { lat: 41.6, lon: 0.6 });
    await damageProfile(laia);
    expect((await env.citas.profiles.status(laia)).profile).toBeNull();
    expect(await env.citas.exportAccount(laia)).toMatchObject({ profile: null });
    await expect(env.citas.profiles.view(marta, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await env.citas.profiles.mode.write(laia, { location: 'nobody' });
    // La fecha de nacimiento no va cifrada, y sigue sin poder cambiarse.
    await expect(createDatingProfile(env.citas, laia)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await createDatingProfile(env.citas, laia, { birthDate: '1998-02-01' });
    expect((await env.citas.profiles.status(laia)).profile).toMatchObject({ gender: 'mujer' });
    expect((await env.citas.profiles.status(laia)).located).toBe(false);
    expect(await env.idOf(laia)).toBe(id);
  });

  test('con sus preferencias dañadas no ve a nadie hasta que las guarda otra vez (REG-04)', async () => {
    for (const person of [marta, laia]) await env.prefs(person, {});
    await damagePreferences(laia);
    expect((await env.citas.profiles.status(laia)).preferences.maxDistanceKm).toBe(50);
    expect(await env.discovered(laia)).toEqual([]);
    await env.prefs(laia, {});
    expect(await env.discovered(laia)).toContain(marta);
  });
});
