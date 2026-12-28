import { LumenError } from '@lumen/contracts';
import { eq, is, isNotNull } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { citasSchema } from '../index';
import { sealJson } from '../sealing';
import {
  buyPlan,
  createDatingProfile,
  PEOPLE,
  setupDaters,
  uploadDatingPhoto,
  noneHeld,
} from '../testing';

const { marta, laia, jordi, aina } = PEOPLE;
const NOT_FOUND = new LumenError('NOT_FOUND');
const VALIDATION_FAILED = new LumenError('VALIDATION_FAILED');
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

let env: Awaited<ReturnType<typeof setupDaters>>;
beforeEach(async () => {
  env = await setupDaters();
});
afterEach(() => env.close());

/** Laia nació el 1-2-1998 en todas estas pruebas. */
const saveLaia = (change = {}) =>
  createDatingProfile(env.citas, laia, { birthDate: '1998-02-01', ...change });
const report = async (from: string, target: string, details: string | null = null) =>
  env.citas.safety.report(from, {
    targetId: await env.idOf(target),
    reason: 'acoso',
    details,
    messages: [],
  });
const photosOf = async (owner: string) => (await env.citas.profiles.row(owner))!.photoIds;

/** Tablas en las que aún hay algo de una cuenta, sea suyo o de otra persona sobre ella. */
async function tablesWith(accountId: string): Promise<string[]> {
  const found = [];
  for (const [name, table] of Object.entries(citasSchema)) {
    if (!is(table, PgTable)) continue;
    const rows = await env.db.select().from(table);
    if (rows.some((row) => Object.values(row).includes(accountId))) found.push(name);
  }
  return found.sort();
}

describe('lo que se borra', () => {
  test('al borrar la cuenta solo quedan las fotos denunciadas, hasta que caducan (NUC-24)', async () => {
    const everything = Object.entries(citasSchema).flatMap(([name, table]) =>
      is(table, PgTable) ? [name] : [],
    );
    await env.citas.plans.change(laia, buyPlan('plus'));
    await env.citas.hidden.hidePerson(laia, aina);
    await env.match(marta, laia);
    await env.citas.profiles.remove(laia);
    await saveLaia();
    await env.prefs(laia, { interestedIn: ['mujer'] });
    await env.like(laia, marta, { superlike: true });
    await report(jordi, laia);
    await env.citas.moderation.remove('perfil', laia);
    // Una tabla nueva tiene que salir aquí: si no, nadie comprueba que se vacía.
    expect(await tablesWith(laia)).toEqual(everything.sort());
    await env.citas.purgeAccount(laia);
    expect(await tablesWith(laia)).toEqual(['media']);
    expect(await tablesWith(marta)).toContain('profiles');
    env.clock.offsetMs += 32 * DAY_MS;
    await env.citas.purgeExpired(noneHeld);
    await env.citas.purgeOrphans();
    expect(await tablesWith(laia)).toEqual([]);
  });

  test('al borrar el perfil se van las preferencias, que dicen la orientación', async () => {
    await env.prefs(laia, { interestedIn: ['mujer'] });
    await env.citas.profiles.remove(laia);
    expect(await env.citas.preferences.stored(laia)).toBeNull();
  });
});

describe('fotos y audios', () => {
  test('la limpieza respeta lo que usa una respuesta y espera un día con lo demás', async () => {
    const [answer, spare] = [
      await uploadDatingPhoto(env.citas, laia),
      await uploadDatingPhoto(env.citas, laia),
    ];
    await saveLaia({ answers: [{ prompt: 'domingo', kind: 'foto', mediaId: answer.id }] });
    env.clock.offsetMs += 23 * HOUR_MS;
    expect(await env.citas.purgeOrphans()).toBe(0);
    env.clock.offsetMs += 2 * HOUR_MS;
    expect(await env.citas.purgeOrphans()).toBe(1);
    await expect(env.citas.openMedia(laia, answer.id)).resolves.toBeDefined();
    await expect(env.citas.openMedia(laia, spare.id)).rejects.toEqual(NOT_FOUND);
  });

  test('un almacén que no contesta no retiene ni a quien guarda ni a quien le da like (VOL-01)', async () => {
    let finish = () => undefined as void;
    const remove = env.blobs.delete.bind(env.blobs);
    const slow = new Promise<void>((resolve) => (finish = resolve));
    env.blobs.delete = async (key) => {
      await slow;
      await remove(key);
    };
    const [old] = await photosOf(laia);
    await saveLaia();
    await env.like(marta, laia);
    // Ya se está borrando: no se puede volver a poner.
    await expect(
      saveLaia({ photoIds: [old!, ...(await photosOf(laia)).slice(1)] }),
    ).rejects.toEqual(VALIDATION_FAILED);
    finish();
    env.blobs.delete = remove;
    await env.citas.purgeOrphans();
    expect(
      await env.db.select().from(citasSchema.media).where(isNotNull(citasSchema.media.removingAt)),
    ).toEqual([]);
  });

  test('la limpieza no se lleva una foto que se acaba de poner (VOL-03)', async () => {
    const [used] = await photosOf(laia);
    // Marcada con lo que se veía antes de que la pusieran en el perfil.
    await env.db
      .update(citasSchema.media)
      .set({ removingAt: env.clock.now() })
      .where(eq(citasSchema.media.id, used!));
    await env.citas.purgeOrphans();
    await expect(env.citas.openMedia(laia, used!)).resolves.toBeDefined();
  });

  test('la misma foto no vale en el perfil y en una respuesta', async () => {
    const [mediaId] = await photosOf(laia);
    const answers = [{ prompt: 'domingo' as const, kind: 'foto' as const, mediaId }];
    await expect(saveLaia({ photoIds: await photosOf(laia), answers })).rejects.toEqual(
      VALIDATION_FAILED,
    );
  });

  test('las de un perfil denunciado se guardan 30 días, solo para quien lo revisa', async () => {
    const [old] = await photosOf(laia);
    await report(marta, laia);
    await saveLaia();
    env.clock.offsetMs += 30 * DAY_MS;
    await env.citas.purgeOrphans();
    await expect(env.citas.moderation.openEvidence(old!)).resolves.toBeDefined();
    await expect(env.citas.openMedia(jordi, old!)).rejects.toEqual(NOT_FOUND);
    env.clock.offsetMs += 2 * DAY_MS;
    await env.citas.purgeOrphans();
    await expect(env.citas.moderation.openEvidence(old!)).rejects.toEqual(NOT_FOUND);
  });

  test('las pruebas de una denuncia siguen mientras las necesita su caso, también tras la baja', async () => {
    const [photo] = await photosOf(laia);
    const { id } = await report(marta, laia);
    await env.citas.purgeAccount(laia);
    await env.citas.purgeAccount(marta);
    const told = () => env.citas.moderation.evidence('perfil', laia, [id]);
    env.clock.offsetMs += 30 * DAY_MS + 1;
    await env.citas.purgeExpired(async (refs) => new Set(refs));
    env.clock.offsetMs += DAY_MS;
    await env.citas.purgeExpired(async (refs) => new Set(refs));
    await env.citas.purgeOrphans();
    expect((await told()).mediaIds).toContain(photo);
    await expect(env.citas.moderation.openEvidence(photo!)).resolves.toBeDefined();
    env.clock.offsetMs += 2 * DAY_MS;
    await env.citas.purgeExpired(noneHeld);
    await env.citas.purgeOrphans();
    expect((await told()).mediaIds).toEqual([]);
    await expect(env.citas.moderation.openEvidence(photo!)).rejects.toEqual(NOT_FOUND);
  });

  test('ni la copia de los datos ni volver a poner una foto dicen que hay una denuncia', async () => {
    const exported = async () => {
      const copy: Record<string, unknown> = await env.citas.exportAccount(laia);
      return (copy.media as { id: string }[]).map(({ id }) => id).sort();
    };
    const photos = await photosOf(laia);
    await report(marta, laia);
    expect(await exported()).toEqual([...photos].sort());
    await saveLaia();
    expect(await exported()).toEqual([...(await photosOf(laia))].sort());
    await expect(saveLaia({ photoIds: photos })).rejects.toEqual(VALIDATION_FAILED);
  });
});

describe('guardar el perfil', () => {
  test('hace falta tener 18 años cumplidos, y una fecha posible', async () => {
    await env.citas.purgeAccount(laia);
    const born = (birthDate: string) => createDatingProfile(env.citas, laia, { birthDate });
    await expect(born('2008-12-21')).rejects.toEqual(VALIDATION_FAILED);
    await expect(born('1900-01-01')).rejects.toEqual(VALIDATION_FAILED);
    await expect(born('2008-12-20')).resolves.toMatchObject({ age: 18 });
  });

  test('las preferencias que llegan con el perfil se guardan a la vez, o ninguna de las dos cosas', async () => {
    await env.citas.profiles.remove(laia);
    const preferences = {
      interestedIn: ['mujer' as const],
      ageMin: 25,
      ageMax: 35,
      maxDistanceKm: 30,
      expandRange: false,
      intentions: [],
    };
    await expect(saveLaia({ preferences, sensitiveConsent: undefined })).rejects.toEqual(
      VALIDATION_FAILED,
    );
    expect(await env.citas.preferences.stored(laia)).toBeNull();
    await saveLaia({ preferences });
    expect(await env.citas.preferences.stored(laia)).toEqual(preferences);
    expect(await env.discovered(jordi)).toEqual([marta]);
  });

  test('una cuenta con una medida se sigue viendo a sí misma, también en su copia (MED-05)', async () => {
    env.identity.restricted.add(laia);
    expect((await env.citas.profiles.status(laia)).profile).toMatchObject({ own: true });
    expect((await env.citas.exportAccount(laia)).profile).toMatchObject({ own: true });
    expect(await env.discovered(jordi)).toEqual([marta]);
  });
});

describe('denuncias y retiradas', () => {
  test('separan también a quien ya se había descartado', async () => {
    await env.citas.likes.pass(marta, await env.idOf(laia));
    await report(marta, laia);
    await expect(env.like(marta, laia)).rejects.toEqual(NOT_FOUND);
  });

  test('el caso solo lleva lo que se dijo de esa cuenta', async () => {
    const { id } = await report(marta, laia, 'De Laia');
    await report(marta, jordi, 'De Jordi');
    const { told } = await env.citas.moderation.evidence('perfil', laia, [id]);
    expect(told).toEqual(['De Laia']);
  });

  test('retirar otra cosa de la cuenta no retira su perfil', async () => {
    await env.citas.moderation.remove('publicacion', laia);
    expect((await env.citas.profiles.status(laia)).removed).toBe(false);
  });

  test('con el perfil retirado no se descubre a nadie', async () => {
    await env.citas.moderation.remove('perfil', laia);
    expect(await env.discovered(laia)).toEqual([]);
  });

  test('en los matches terminados se dice a quién se ha denunciado ya, solo a quien lo hizo', async () => {
    await env.match(marta, laia);
    await report(marta, laia);
    expect((await env.citas.matches.ended(marta)).people).toMatchObject([{ reported: true }]);
    expect((await env.citas.matches.ended(laia)).people).toMatchObject([{ reported: false }]);
  });

  test('volver a hacer match lo quita de los terminados, y con el id de antes no se llega a nadie', async () => {
    await env.match(marta, laia);
    await env.citas.profiles.remove(laia);
    await saveLaia();
    await expect(env.citas.profiles.view(marta, laia)).rejects.toEqual(NOT_FOUND);
    await env.match(marta, laia);
    expect((await env.citas.matches.ended(marta)).people).toEqual([]);
    expect((await env.citas.matches.ended(laia)).people).toEqual([]);
  });
});

describe('likes', () => {
  test('no llega a quien está en pausa, aunque te diera like antes', async () => {
    await env.like(laia, marta);
    await env.visibility(laia, { paused: true });
    await expect(env.like(marta, laia)).rejects.toEqual(NOT_FOUND);
  });

  test('dar like quita el descarte', async () => {
    await env.citas.likes.pass(marta, await env.idOf(laia));
    await env.like(marta, laia);
    expect(await env.db.select().from(citasSchema.passes)).toEqual([]);
  });

  test('un match es de cuando se hace, aunque un like se hubiera retirado antes', async () => {
    await env.like(marta, laia);
    await env.citas.likes.pass(marta, await env.idOf(laia));
    env.clock.offsetMs += 5 * DAY_MS;
    await env.like(laia, marta);
    env.clock.offsetMs += 10 * DAY_MS;
    const now = env.clock.now().getTime();
    await env.like(marta, laia);
    const { matchedAt } = await env.citas.matches.one(marta, laia);
    expect(Date.parse(matchedAt)).toBeGreaterThanOrEqual(now);
  });

  test('sin destacados, la espera es la del que antes vuelve a dejar uno libre', async () => {
    await env.citas.plans.change(marta, buyPlan('plus'));
    await env.like(marta, laia, { superlike: true });
    env.clock.offsetMs += 4 * DAY_MS;
    await env.like(marta, jordi, { superlike: true });
    await env.citas.plans.change(marta, buyPlan('gratis'));
    await env.citas.profiles.remove(jordi);
    await createDatingProfile(env.citas, jordi, { gender: 'hombre', birthDate: '1997-07-07' });
    await expect(env.like(marta, jordi, { superlike: true })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfter: expect.closeTo((7 * DAY_MS) / 1000, -2),
    });
  });

  test('los recibidos van del más reciente al más antiguo', async () => {
    await env.citas.plans.change(marta, buyPlan('plus'));
    await env.like(laia, marta);
    env.clock.offsetMs += HOUR_MS;
    await env.like(jordi, marta);
    const { likes } = await env.citas.matches.received(marta);
    expect(likes.map((l) => l.profile?.displayName)).toEqual(['Jordi', 'Laia']);
  });
});

test('con más de cien pendientes, el aviso dice los que hay y uno nuevo se nota (REG-05)', async () => {
  const later = new Date(env.clock.now().getTime() + HOUR_MS);
  const [row] = await env.db
    .select()
    .from(citasSchema.profiles)
    .where(eq(citasSchema.profiles.accountId, jordi));
  const crowd = Array.from({ length: 101 }, (_, i) => {
    const suffix = String(i).padStart(12, '0');
    const accountId = `01900000-0000-7000-9000-${suffix}`;
    env.identity.add(accountId, `u${suffix}`, 'X');
    const sensitive = sealJson(env.keys.field, `citas.profile:${accountId}`, {
      gender: 'hombre',
      intention: 'pareja',
    });
    return { ...row!, accountId, id: `01900000-0000-7000-a000-${suffix}`, sensitive };
  });
  await env.db.insert(citasSchema.profiles).values(crowd);
  await env.db.insert(citasSchema.likes).values(
    crowd.map(({ accountId }, i) => ({
      likerId: accountId,
      targetId: marta,
      // El único normal es el más reciente.
      superlike: i > 0,
      createdAt: i ? env.clock.now() : later,
    })),
  );
  expect((await env.citas.matches.list(marta)).likesReceived).toBe(101);
  expect(await env.citas.center.notices!({ accountId: marta, sessionId: 'sesion' })).toMatchObject([
    { kind: 'citas.like', others: 101, at: later.toISOString() },
  ]);
});

test('con miles de likes, un destacado no se queda fuera del tope ni un perfil dañado lo rompe (VOL-02, VOL-08)', async () => {
  await env.like(laia, marta, { superlike: true });
  const [row] = await env.db
    .select()
    .from(citasSchema.profiles)
    .where(eq(citasSchema.profiles.accountId, jordi));
  // Copias de Jordi: lo cifrado va atado a su cuenta, así que ninguna se puede leer.
  const crowd = Array.from({ length: 500 }, (_, i) => {
    const suffix = String(i).padStart(12, '0');
    return {
      accountId: `01900000-0000-7000-9000-${suffix}`,
      id: `01900000-0000-7000-a000-${suffix}`,
    };
  });
  for (const { accountId } of crowd) env.identity.add(accountId, `u${accountId.slice(-4)}`, 'X');
  await env.db.insert(citasSchema.profiles).values(crowd.map((ids) => ({ ...row!, ...ids })));
  await env.db.insert(citasSchema.likes).values(
    crowd.map(({ accountId }) => ({
      likerId: accountId,
      targetId: marta,
      item: null,
      comment: null,
      superlike: false,
      createdAt: new Date(env.clock.now().getTime() + HOUR_MS),
    })),
  );
  expect((await env.citas.matches.received(marta)).likes).toMatchObject([{ superlike: true }]);
  expect(await env.discovered(marta)).toEqual([laia, jordi]);
});
