import { LumenError } from '@lumen/contracts';
import { citasSchema } from '../index';
import {
  buyPlan,
  createDatingProfile,
  PEOPLE,
  setupCitasWithPeople,
  profileIdOf,
  discoveredBy,
} from '../testing';

const { marta, laia, jordi } = PEOPLE;
let env: Awaited<ReturnType<typeof setupCitasWithPeople>>;
const idOf = (accountId: string) => profileIdOf(env.citas, accountId);
const like = async (from: string, to: string, change = {}) =>
  env.citas.likes.like(from, {
    targetId: await idOf(to),
    item: null,
    comment: null,
    superlike: false,
    ...change,
  });
const discoverIds = (viewer: string) => discoveredBy(env.citas, viewer);

beforeEach(async () => {
  env = await setupCitasWithPeople();
  await createDatingProfile(env.citas, marta, {
    opener: '¿Playa o montaña? Justifica tu respuesta.',
  });
  await createDatingProfile(env.citas, laia, { birthDate: '1998-02-01' });
  await createDatingProfile(env.citas, jordi, { gender: 'hombre', birthDate: '1997-07-07' });
});
afterEach(() => env.close());

describe('Matches (CIT-10, CIT-11)', () => {
  test('el like mutuo es match para las dos, con lo que le gustó y su pregunta para empezar', async () => {
    await like(laia, marta, {
      item: { kind: 'respuesta', prompt: 'domingo' },
      comment: 'Yo también soy de vermut',
    });
    expect(await env.citas.matches.list(marta)).toEqual({ matches: [], likesReceived: 1 });
    await like(marta, laia);

    const forMarta = await env.citas.matches.list(marta);
    expect(forMarta.likesReceived).toBe(0);
    expect(forMarta.matches).toMatchObject([
      {
        profile: { accountId: laia, own: false },
        theirItem: { kind: 'respuesta', prompt: 'domingo' },
        theirComment: 'Yo también soy de vermut',
      },
    ]);
    const forLaia = await env.citas.matches.list(laia);
    expect(forLaia.matches[0]).toMatchObject({
      profile: { accountId: marta, opener: '¿Playa o montaña? Justifica tu respuesta.' },
      theirItem: null,
    });
  });

  test('quien te ha dado like sale antes en Descubrir', async () => {
    await like(jordi, marta);
    expect((await discoverIds(marta))[0]).toBe(jordi);
  });

  test('sin perfil no hay matches', async () => {
    await expect(env.citas.matches.list(PEOPLE.aina)).rejects.toEqual(new LumenError('NOT_FOUND'));
  });
});

describe('Deshacer un match (CIT-38)', () => {
  test('desaparece para las dos y no vuelven a verse en Descubrir', async () => {
    await like(laia, marta);
    await like(marta, laia);
    await env.citas.matches.unmatch(laia, marta);
    expect((await env.citas.matches.list(marta)).matches).toEqual([]);
    expect((await env.citas.matches.list(laia)).matches).toEqual([]);
    expect(await discoverIds(marta)).toEqual([jordi]);
    expect(await discoverIds(laia)).not.toContain(marta);
    // Tampoco se abre ya el perfil por su enlace, ni sus fotos (SEG-62).
    await expect(env.citas.profiles.view(marta, await idOf(laia))).rejects.toEqual(
      new LumenError('NOT_FOUND'),
    );
    const { photoIds } = (await env.citas.profiles.row(laia))!;
    await expect(env.citas.openMedia(marta, photoIds[0]!)).rejects.toEqual(
      new LumenError('NOT_FOUND'),
    );
    // Repetirlo, o hacerlo cuando la otra persona ya lo ha hecho, no falla.
    await expect(env.citas.matches.unmatch(marta, laia)).resolves.toBeUndefined();
  });

  test('sin match no hay nada que deshacer, y no se dice; bloquear también lo borra', async () => {
    await like(marta, jordi);
    await expect(env.citas.matches.unmatch(marta, await idOf(jordi))).resolves.toBeUndefined();
    await like(jordi, marta);
    env.identity.block(jordi, marta);
    await env.citas.onBlocked(jordi, marta);
    expect((await env.citas.matches.list(marta)).matches).toEqual([]);
  });
});

describe('Denuncias (CIT-24)', () => {
  test('se guarda cifrada con los mensajes adjuntados y las dos personas dejan de verse', async () => {
    await like(laia, marta);
    await like(marta, laia);
    const messages = [{ sentAt: '2026-12-20T20:00:00.000Z', text: 'Mensaje de prueba' }];
    const { id } = await env.citas.safety.report(marta, {
      targetId: await idOf(laia),
      reason: 'mensajes',
      details: null,
      messages,
    });
    expect(await env.citas.moderation.evidence('perfil', laia, [id])).toMatchObject({ messages });
    const [stored] = await env.db.select().from(citasSchema.reports);
    expect(JSON.stringify(stored)).not.toContain('Mensaje de prueba');
    expect((await env.citas.matches.list(marta)).matches).toEqual([]);
    expect(await discoverIds(laia)).not.toContain(marta);
    expect(await discoverIds(marta)).toEqual([jordi]);
  });

  test('no a una misma; a quien no está en Citas, sin efecto', async () => {
    const report = { reason: 'otro' as const, details: null, messages: [] };
    await expect(
      env.citas.safety.report(marta, { ...report, targetId: await idOf(marta) }),
    ).rejects.toEqual(new LumenError('VALIDATION_FAILED'));
    // A quien no está en Citas se contesta igual, sin guardar nada: denunciar no delata quién
    // tiene perfil (SEG-65).
    expect(
      await env.citas.safety.report(marta, { ...report, targetId: await idOf(PEOPLE.aina) }),
    ).toMatchObject({ filed: null });
    expect(await env.db.select().from(citasSchema.reports)).toEqual([]);
  });
});

describe('Moderación (TRV-07)', () => {
  test('un perfil retirado no sale en Descubrir ni se puede ver hasta que se devuelve', async () => {
    const { id } = await env.citas.safety.report(marta, {
      targetId: await idOf(laia),
      reason: 'perfil-falso',
      details: 'Usa fotos de otra persona',
      messages: [],
    });
    expect(await env.citas.moderation.evidence('perfil', laia, [id])).toMatchObject({
      text: 'Mercado, vermut y siesta',
      told: ['Usa fotos de otra persona'],
    });
    await env.citas.moderation.remove('perfil', laia);
    expect(await discoverIds(jordi)).not.toContain(laia);
    expect(await env.citas.profiles.visibleTo(jordi, laia)).toBeNull();
    // Quien tiene el perfil retirado tampoco mira a nadie (SEG-63).
    expect(await env.citas.profiles.visibleTo(laia, jordi)).toBeNull();
    await env.citas.moderation.restore('perfil', laia);
    expect(await discoverIds(jordi)).toContain(laia);
  });
});

describe('Centro de avisos e Inicio (TRV-02, TRV-04)', () => {
  const viewer = (accountId: string) => ({ accountId, sessionId: 'sesion' });

  test('avisa de los matches y de los likes; de un like no dice de quién es, ni con plan', async () => {
    await like(marta, laia);
    await like(laia, marta);
    await like(jordi, marta);
    const notices = await env.citas.center.notices!(viewer(marta));
    expect(notices.map((n) => [n.kind, n.actors.map((a) => a.username), n.others])).toEqual([
      ['citas.like', [], 1],
      ['citas.match', ['laiagiro'], 0],
    ]);
    await env.citas.plans.change(marta, buyPlan('plus'));
    const [likeNotice] = await env.citas.center.notices!(viewer(marta));
    expect(likeNotice).toMatchObject({ actors: [], others: 1 });
  });

  test('quien cierra el match ya lo ha visto: solo se avisa a la otra persona (AVI-07)', async () => {
    await like(laia, marta);
    env.clock.offsetMs += 1000;
    await like(marta, laia);
    expect(await env.citas.center.notices!(viewer(marta))).toEqual([]);
    expect(await env.citas.center.notices!(viewer(laia))).toHaveLength(1);
    expect(await env.citas.center.homeItems!(viewer(marta))).toHaveLength(1);
  });

  test('en Inicio, los matches de la última semana y los likes por contestar', async () => {
    await like(laia, marta);
    await like(marta, laia);
    await like(jordi, marta);
    const items = await env.citas.center.homeItems!(viewer(marta));
    expect(items.map((i) => [i.kind, i.count])).toEqual([
      ['citas.matches', 1],
      ['citas.likes', 1],
    ]);
    env.clock.offsetMs = 8 * 24 * 3600_000;
    expect((await env.citas.center.homeItems!(viewer(marta))).map((i) => i.kind)).toEqual([
      'citas.likes',
    ]);
  });

  test('con el perfil en pausa no se anuncian likes, y los matches siguen (INT-10)', async () => {
    await like(marta, laia);
    await like(laia, marta);
    await like(jordi, marta);
    await env.citas.profiles.setVisibility(marta, { paused: true, incognito: false });
    expect((await env.citas.center.notices!(viewer(marta))).map((n) => n.kind)).toEqual([
      'citas.match',
    ]);
    expect(await env.citas.center.homeItems!(viewer(marta))).toEqual([]);
  });

  test('sin perfil de Citas no aporta nada', async () => {
    expect(await env.citas.center.notices!(viewer(PEOPLE.aina))).toEqual([]);
    expect(await env.citas.center.homeItems!(viewer(PEOPLE.aina))).toEqual([]);
  });
});
