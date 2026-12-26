// Silenciar, «No me interesa», quién dio me gusta, descripciones de fotos, solicitudes aceptadas,
// invitar a más gente y cambiar el nombre de una colección (auditoría de Social, ronda 8).
import { PEOPLE, publishPost } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();

const makePrivate = (accountId: string) =>
  social().profiles.update(accountId, {
    ...{ displayName: null, bio: '', link: null, showVerified: true, aiAccount: false },
    private: true,
  });
const inFeed = async (viewer: string, mode: 'para-ti' | 'siguiendo') =>
  (await social().feed.feed(viewer, mode)).posts.map((p) => p.id);

describe('Silenciar una cuenta', () => {
  test('lo suyo sale del feed y vuelve al dejar de silenciarla; su perfil se sigue viendo', async () => {
    await social().follows.follow(MARTA, LAIA);
    const { id } = await publishPost(social(), LAIA);
    await social().safety.mutes.set(MARTA, LAIA, true);
    expect(await inFeed(MARTA, 'siguiendo')).toEqual([]);
    expect(await inFeed(MARTA, 'para-ti')).toEqual([]);
    expect((await social().posts.get(MARTA, id)).id).toBe(id);
    expect((await social().safety.mutes.list(MARTA)).accounts).toMatchObject([
      { username: 'laiagiro' },
    ]);
    // Es de quien silencia: ni a Laia ni a otra persona les cambia nada.
    expect((await social().safety.mutes.list(LAIA)).accounts).toEqual([]);
    expect(await inFeed(JORDI, 'para-ti')).toEqual([id]);

    await social().safety.mutes.set(MARTA, LAIA, false);
    expect(await inFeed(MARTA, 'siguiendo')).toEqual([id]);
  });

  test('no se puede silenciar a una misma', async () => {
    await expect(social().safety.mutes.set(MARTA, MARTA, true)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });
});

describe('«No me interesa»', () => {
  test('esa publicación no se vuelve a recomendar, y solo a quien lo ha dicho', async () => {
    const boring = await publishPost(social(), LAIA);
    const other = await publishPost(social(), LAIA);
    await social().safety.setNotInterested(MARTA, boring.id, true);
    expect(await inFeed(MARTA, 'para-ti')).toEqual([other.id]);
    expect(await inFeed(JORDI, 'para-ti')).toHaveLength(2);
    await social().safety.setNotInterested(MARTA, boring.id, false);
    expect(await inFeed(MARTA, 'para-ti')).toHaveLength(2);
  });
});

test('silenciar entre página y página no se salta ninguna publicación', async () => {
  for (let i = 0; i < 7; i++) await publishPost(social(), i % 2 ? LAIA : JORDI);
  const first = await social().feed.feed(MARTA, 'para-ti', undefined, 3);
  await social().safety.mutes.set(MARTA, LAIA, true);
  const seen = first.posts.map((p) => p.id);
  let next = first.next;
  while (next) {
    const page = await social().feed.feed(MARTA, 'para-ti', next, 3);
    expect(page.posts.every((p) => p.author.username === 'jordimas')).toBe(true);
    seen.push(...page.posts.map((p) => p.id));
    next = page.next;
  }
  const jordi = (await social().posts.byAuthor(MARTA, JORDI)).posts.map((p) => p.id);
  expect(jordi.filter((id) => !seen.includes(id))).toEqual([]);
});

describe('Quién ha dado me gusta (SOC-17)', () => {
  test('se ve la lista, sin las cuentas bloqueadas', async () => {
    const { id } = await publishPost(social(), MARTA);
    await social().interactions.like(LAIA, id);
    await social().interactions.like(JORDI, id);
    env().identity.block(JORDI, AINA);
    const names = async (viewer: string) =>
      (await social().interactions.likers(viewer, id)).people.map((p) => p.username).sort();
    expect(await names(MARTA)).toEqual(['jordimas', 'laiagiro']);
    expect(await names(AINA)).toEqual(['laiagiro']);
  });

  test('con el recuento oculto solo la ve su autora', async () => {
    const { id } = await publishPost(social(), MARTA, { hideLikes: true });
    await social().interactions.like(LAIA, id);
    await expect(social().interactions.likers(JORDI, id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect((await social().interactions.likers(MARTA, id)).people).toHaveLength(1);
  });
});

test('la descripción de una foto se guarda y se cambia al editar (NFR-13)', async () => {
  const post = await publishPost(social(), MARTA);
  const [media] = post.media;
  const edit = (alt: string) =>
    social().posts.update(MARTA, post.id, {
      ...{ caption: '', location: null, hideLikes: false, music: null, mediaIds: [media!.id] },
      alts: { [media!.id]: alt },
    });
  await edit('La Seu Vella al atardecer');
  expect((await social().posts.get(LAIA, post.id)).media[0]).toMatchObject({
    alt: 'La Seu Vella al atardecer',
  });
  // Quien revisa una denuncia también la lee.
  expect((await social().moderation.evidence('publicacion', post.id)).text).toBe(
    'La Seu Vella al atardecer',
  );
  await edit('');
  expect((await social().posts.get(LAIA, post.id)).media[0]!.alt ?? '').toBe('');
});

test('una solicitud aceptada se avisa a quien la mandó, y seguir a una cuenta abierta no', async () => {
  await makePrivate(LAIA);
  await social().follows.follow(MARTA, LAIA);
  await social().follows.follow(MARTA, JORDI);
  expect((await social().activity.get(MARTA)).accepted ?? []).toEqual([]);
  await social().follows.accept(LAIA, MARTA);
  expect((await social().activity.get(MARTA)).accepted).toMatchObject([
    { actor: { username: 'laiagiro' } },
  ]);
  const notices = await social().center.notices!({ accountId: MARTA, sessionId: 's' });
  expect(notices.map((n) => n.kind)).toContain('social.accepted');
});

test('quien organiza invita a más gente que le sigue, y nadie más puede', async () => {
  await social().follows.follow(LAIA, MARTA);
  await social().follows.follow(JORDI, MARTA);
  const { id } = await social().events.create(MARTA, {
    ...{ title: 'Cena', place: 'Lleida', description: '', guests: [LAIA], pot: false },
    startsAt: new Date(env().clock.now().getTime() + 48 * HOUR).toISOString(),
  });
  await social().events.reply(LAIA, id, 'voy');
  await expect(social().events.invite(LAIA, id, [JORDI])).rejects.toThrow();
  // Aina no sigue a Marta.
  await expect(social().events.invite(MARTA, id, [AINA])).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  later(HOUR);
  const { guests } = await social().events.invite(MARTA, id, [LAIA, JORDI]);
  expect(guests.map((g) => [g.profile.username, g.answer]).sort()).toEqual([
    ['jordimas', null],
    ['laiagiro', 'voy'],
  ]);
  // El aviso lleva la hora de la invitación, no la del evento: si no, llegaría ya leído.
  const [notice] = await social().center.notices!({ accountId: JORDI, sessionId: 's' });
  expect(Date.parse(notice!.at)).toBeGreaterThan(Date.now() + HOUR / 2);
});

test('una colección cambia de nombre, y solo la suya', async () => {
  const collection = await social().saves.createCollection(MARTA, 'Rutas');
  await expect(social().saves.renameCollection(LAIA, collection.id, 'Mía')).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await social().saves.renameCollection(MARTA, collection.id, 'Montaña');
  expect((await social().saves.overview(MARTA)).collections).toMatchObject([{ name: 'Montaña' }]);
});
