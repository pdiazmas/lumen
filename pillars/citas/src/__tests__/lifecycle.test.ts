import { LumenError } from '@lumen/contracts';
import { citasSchema } from '../index';
import {
  buyPlan,
  createDatingProfile,
  PEOPLE,
  uploadDatingPhoto,
  setupDaters,
  noneHeld,
} from '../testing';

const { marta, laia, jordi, aina } = PEOPLE;
const NOT_FOUND = new LumenError('NOT_FOUND');
const FORBIDDEN = new LumenError('FORBIDDEN');
const VALIDATION_FAILED = new LumenError('VALIDATION_FAILED');
const LLEIDA = { lat: 41.6176, lon: 0.62 };

let env: Awaited<ReturnType<typeof setupDaters>>;
beforeEach(async () => {
  env = await setupDaters();
});
afterEach(() => env.close());

describe('guardar y borrar el perfil', () => {
  const save = (change = {}) =>
    createDatingProfile(env.citas, laia, { birthDate: '1998-02-01', ...change });

  test('la fecha de nacimiento no se cambia una vez creado', async () => {
    await expect(save({ birthDate: '2000-02-01' })).rejects.toEqual(VALIDATION_FAILED);
    expect((await env.citas.profiles.status(laia)).profile?.birthDate).toBe('1998-02-01');
  });

  test('una foto subida para otro cambio no se borra al guardar', async () => {
    const photo = await uploadDatingPhoto(env.citas, laia);
    await save({ job: 'Enfermera' });
    await expect(env.citas.openMedia(laia, photo.id)).resolves.toBeDefined();
  });

  test('borrarlo se lleva likes, matches y descartes, pero no a quién se oculta ni el plan', async () => {
    await env.match(marta, laia);
    await env.citas.likes.pass(laia, await env.idOf(jordi));
    await env.citas.hidden.hidePerson(laia, aina);
    await env.citas.plans.change(laia, buyPlan('plus'));
    await env.citas.profiles.remove(laia);
    expect((await env.citas.matches.ids(marta)).accountIds).toEqual([]);
    await save();
    expect((await env.discovered(laia)).sort()).toEqual([marta, jordi].sort());
    expect((await env.citas.hidden.list(laia)).people).toHaveLength(1);
    expect((await env.citas.profiles.status(laia)).plan).toBe('plus');
  });

  test('si el almacenamiento falla, el perfil se borra igual y el archivo se reintenta', async () => {
    const remove = env.blobs.delete.bind(env.blobs);
    env.blobs.delete = () => Promise.reject(new Error('sin red'));
    await env.citas.profiles.remove(laia);
    expect((await env.citas.profiles.status(laia)).profile).toBeNull();
    env.blobs.delete = remove;
    env.clock.offsetMs += 25 * 3600_000;
    expect(await env.citas.purgeOrphans()).toBe(3);
  });
});

describe('moderación (TRV-07)', () => {
  const report = async (from: string, details: string | null = null) =>
    env.citas.safety.report(from, {
      targetId: await env.idOf(laia),
      reason: 'perfil-falso',
      details,
      messages: [],
    });

  test('la retirada vale para la cuenta: borrar el perfil antes no la evita', async () => {
    await env.citas.profiles.remove(laia);
    await env.citas.moderation.remove('perfil', laia);
    await expect(createDatingProfile(env.citas, laia)).rejects.toEqual(FORBIDDEN);
    await env.citas.moderation.restore('perfil', laia);
    await expect(
      createDatingProfile(env.citas, laia, { birthDate: '1998-02-01' }),
    ).resolves.toBeDefined();
  });

  test('las pruebas son las del momento de la denuncia, aunque cambie las fotos o borre el perfil', async () => {
    const { photos } = await env.citas.profiles.view(marta, await env.idOf(laia));
    const { id } = await report(marta, 'Fotos de otra persona');
    await createDatingProfile(env.citas, laia, { birthDate: '1998-02-01', job: 'Actriz' });
    await env.citas.profiles.remove(laia);
    env.clock.offsetMs += 2 * 24 * 3600_000;
    await env.citas.purgeOrphans();
    const evidence = await env.citas.moderation.evidence('perfil', laia, [id]);
    expect(evidence.mediaIds).toEqual(photos);
    expect(evidence.told).toEqual(['Fotos de otra persona']);
    // Solo las abre el equipo: ni quien las quitó sabe que siguen guardadas.
    await expect(env.citas.openMedia(laia, photos[0]!)).rejects.toEqual(NOT_FOUND);
    await expect(env.citas.moderation.openEvidence(photos[0]!)).resolves.toBeDefined();
    expect(await env.citas.exportAccount(laia)).toMatchObject({ media: [] });
    env.clock.offsetMs += 30 * 24 * 3600_000;
    await env.citas.purgeOrphans();
    await expect(env.citas.moderation.openEvidence(photos[0]!)).rejects.toEqual(NOT_FOUND);
  });

  test('quién decía ser se guarda: cambiarse el nombre o borrar el perfil no lo tapa (INT-03)', async () => {
    const { id } = await report(marta);
    const about = async () => (await env.citas.moderation.evidence('perfil', laia, [id])).about;
    expect(await about()).toBe('Laia Giró, 28 años, mujer');
    env.identity.add(laia, 'laiagiro', 'Otra Persona');
    expect(await about()).toBe(
      'Al denunciarlo: Laia Giró, 28 años, mujer. Ahora: Otra Persona, 28 años, mujer',
    );
    await env.citas.profiles.remove(laia);
    expect(await about()).toBe('Laia Giró, 28 años, mujer');
  });

  test('la denuncia de quien borró su cuenta sigue en el caso, y la segunda suma pruebas', async () => {
    const first = await report(marta, 'Primera');
    await report(marta, 'Segunda');
    const gone = await report(jordi, 'De Jordi');
    await env.citas.purgeAccount(jordi);
    const { told } = await env.citas.moderation.evidence('perfil', laia, [first.id, gone.id]);
    expect(told).toEqual(['Primera', 'Segunda', 'De Jordi']);
  });

  test('con el perfil retirado se puede borrar, pero no volver', async () => {
    await env.citas.moderation.remove('perfil', laia);
    await env.citas.profiles.remove(laia);
    expect(await env.citas.profiles.status(laia)).toMatchObject({ removed: true, profile: null });
    await expect(createDatingProfile(env.citas, laia)).rejects.toEqual(FORBIDDEN);
  });

  test('lo que escribió con su like va en las pruebas, aunque denunciarla lo borre', async () => {
    await env.like(laia, marta, { comment: 'Mensaje que molesta' });
    const { id } = await report(marta);
    const { messages, recorded } = await env.citas.moderation.evidence('perfil', laia, [id]);
    expect(messages).toEqual([]);
    expect(recorded?.map((m) => m.text)).toEqual(['Mensaje que molesta']);
  });
});

describe('matches que ya no lo son (CIT-24, CIT-38)', () => {
  const report = (targetId: string) =>
    env.citas.safety.report(marta, { targetId, reason: 'acoso', details: null, messages: [] });
  const ended = async (who: string) =>
    (await env.citas.matches.ended(who)).people.map((p) => p.accountId);

  test.each([
    ['deshacerlo', () => env.citas.matches.unmatch(laia, marta)],
    ['bloquear', () => env.citas.onBlocked(laia, marta)],
    ['borrar el perfil', () => env.citas.profiles.remove(laia)],
  ])('tras %s se puede denunciar durante 30 días', async (_, end) => {
    await env.match(marta, laia);
    await end();
    expect(await ended(marta)).toEqual([laia]);
    expect((await report(laia)).filed).toBe(laia);
    env.clock.offsetMs += 31 * 24 * 3600_000;
    await env.citas.purgeExpired(noneHeld);
    expect(await ended(marta)).toEqual([]);
    expect((await report(laia)).filed).toBeNull();
  });

  test('con el id de una cuenta que no ha sido match no se guarda nada ni se averigua nada', async () => {
    expect((await report(jordi)).filed).toBeNull();
    await expect(env.citas.profiles.view(marta, jordi)).rejects.toEqual(NOT_FOUND);
    await expect(env.citas.likes.pass(marta, jordi)).resolves.toBeUndefined();
    await expect(env.citas.matches.unmatch(marta, jordi)).resolves.toBeUndefined();
  });

  test('un match con el perfil retirado conserva el chat, sin mensajes nuevos', async () => {
    await env.match(marta, laia);
    expect(await env.citas.matches.ids(marta)).toEqual({ accountIds: [laia], suspended: [] });
    await env.citas.moderation.remove('perfil', laia);
    const suspended = { accountIds: [laia], suspended: [laia] };
    expect(await env.citas.matches.ids(marta)).toEqual(suspended);
  });

  test('pasar y volver a dar like conserva la fecha: no es un aviso nuevo', async () => {
    await env.like(marta, laia);
    const at = async () => (await env.citas.matches.received(laia)).likes.map((l) => l.likedAt);
    const [first] = await at();
    env.clock.offsetMs += 3600_000;
    await env.citas.likes.pass(marta, await env.idOf(laia));
    await env.like(marta, laia);
    expect(await at()).toEqual([first]);
  });

  test('un bloqueo que llega a la vez que el like lo impide', async () => {
    const reachable = env.citas.profiles.reachable.bind(env.citas.profiles);
    env.citas.profiles.reachable = async (viewer, target) => {
      const visible = await reachable(viewer, target);
      env.identity.block(marta, laia);
      return visible;
    };
    await expect(env.like(marta, laia)).rejects.toEqual(NOT_FOUND);
  });
});

describe('copia de los datos (NUC-17)', () => {
  test('sale abierta y completa, sin decir qué contactos usan LUMEN', async () => {
    env.identity.phones.set('+34600000002', laia);
    await env.citas.locate(marta, LLEIDA);
    await env.prefs(marta, { interestedIn: ['hombre'] });
    await env.citas.hidden.hideContacts(marta, ['+34600000002']);
    await env.citas.hidden.hidePerson(marta, jordi);
    await env.citas.safety.report(marta, {
      targetId: await env.idOf(jordi),
      reason: 'otro',
      details: 'Detalle propio',
      messages: [],
    });
    const copy = await env.citas.exportAccount(marta);
    expect(copy).toMatchObject({
      settings: [{ lat: 41.6, lon: 0.6, paused: false }],
      preferences: [{ interestedIn: ['hombre'] }],
      hidden: [{ hiddenId: jordi }],
      hiddenContacts: [{ count: 1 }],
      reports: [{ targetId: await env.idOf(jordi), details: 'Detalle propio' }],
    });
    // La denuncia los separa: que lo estén tampoco se dice en la copia de la otra persona.
    expect(await env.citas.exportAccount(jordi)).toMatchObject({ passes: [] });
    const text = JSON.stringify(copy);
    expect(text).not.toContain(laia);
    expect(text).not.toContain('citas/media/');
  });
});

describe('ocultarse de la agenda (CIT-36)', () => {
  test('cada envío sustituye al anterior y no toca a las personas elegidas a mano', async () => {
    env.identity.phones.set('+34600000002', laia).set('+34600000003', jordi);
    await env.citas.hidden.hidePerson(marta, laia);
    await env.citas.hidden.hideContacts(marta, ['+34600000003']);
    expect(await env.discovered(marta)).toEqual([]);
    expect(await env.citas.hidden.hideContacts(marta, ['+34600000002'])).toMatchObject({
      contacts: 1,
    });
    expect(await env.discovered(marta)).toEqual([jordi]);
    await env.citas.hidden.showContacts(marta);
    expect(await env.citas.hidden.list(marta)).toMatchObject({
      contacts: 0,
      people: [{ accountId: laia }],
    });
  });
});

describe('cifrado (SEC-15)', () => {
  test('el largo de lo cifrado no dice qué género ni qué intención es', async () => {
    const sealed = async () =>
      (await env.db.select().from(citasSchema.profiles)).map((r) => r.sensitive.length);
    await createDatingProfile(env.citas, marta, { gender: 'no-binario', intention: 'casual' });
    expect(new Set(await sealed()).size).toBe(1);
  });
});
