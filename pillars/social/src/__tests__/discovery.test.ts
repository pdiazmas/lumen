import type { LumenTagRef, PostCreate } from '@lumen/contracts';
import { PEOPLE, publishPost, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();

const publish = (author: string, change: Partial<PostCreate> = {}) =>
  publishPost(social(), author, change);
const makePrivate = (accountId: string) =>
  social().profiles.update(accountId, {
    displayName: null,
    bio: '',
    link: null,
    private: true,
    showVerified: true,
    aiAccount: false,
  });
const ids = (page: { posts: { id: string }[] }) => page.posts.map((p) => p.id);

describe('Explorar (SOC-12)', () => {
  test('muestra cuentas que no sigues, filtra por interés y busca personas, etiquetas y lugares', async () => {
    await social().follows.follow(MARTA, JORDI);
    const followed = await publish(JORDI, { caption: '#comida' });
    const food = await publish(LAIA, { caption: 'Brunch #receta', location: 'Gràcia, Barcelona' });
    const art = await publish(AINA, { caption: 'Museo #arte' });
    expect(ids(await social().feed.explore(MARTA))).toEqual(
      expect.arrayContaining([food.id, art.id]),
    );
    expect(ids(await social().feed.explore(MARTA))).not.toContain(followed.id);
    expect(ids(await social().feed.explore(MARTA, 'comida'))).toEqual([food.id]);

    const found = await social().search.search(MARTA, 'rec');
    expect(found.tags).toEqual([{ tag: 'receta', posts: 1 }]);
    expect((await social().search.search(MARTA, 'gràcia')).places).toEqual([
      { name: 'Gràcia, Barcelona', posts: 1 },
    ]);
    expect((await social().search.search(MARTA, '@laia')).accounts.map((a) => a.username)).toEqual([
      'laiagiro',
    ]);
    expect(ids(await social().feed.place(MARTA, 'Gràcia, Barcelona'))).toEqual([food.id]);
  });

  test('con «Menos» desaparece lo denunciado; lo que denuncias no te vuelve a salir', async () => {
    const post = await publish(LAIA);
    await social().safety.report(JORDI, {
      kind: 'publicacion',
      targetId: post.id,
      reason: 'explicit',
    });
    expect(ids(await social().feed.explore(MARTA))).toContain(post.id);
    expect(ids(await social().feed.explore(JORDI))).not.toContain(post.id);
    const settings = (await social().safety.overview(MARTA)).settings;
    await social().safety.update(MARTA, { ...settings, sensitive: 'menos' });
    expect(ids(await social().feed.explore(MARTA))).not.toContain(post.id);
  });
});

describe('Reposts (SOC-14)', () => {
  test('se repostea con nota y sale en la pestaña del perfil con el autor', async () => {
    const post = await publish(LAIA, { caption: 'Atardecer' });
    await social().reposts.create(MARTA, post.id, 'Qué foto');
    const page = await social().reposts.list(JORDI, MARTA);
    expect(page.reposts).toEqual([
      expect.objectContaining({ note: 'Qué foto', post: expect.objectContaining({ id: post.id }) }),
    ]);
    expect(page.reposts[0]!.post.author.username).toBe('laiagiro');
    expect((await social().posts.get(MARTA, post.id)).reposted).toBe(true);
    await social().reposts.remove(MARTA, post.id);
    expect((await social().reposts.list(JORDI, MARTA)).reposts).toEqual([]);
  });

  test('no se repostea lo propio, lo de cuentas privadas ni si el autor no deja', async () => {
    const own = await publish(MARTA);
    await expect(social().reposts.create(MARTA, own.id, null)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const post = await publish(LAIA);
    const settings = (await social().safety.overview(LAIA)).settings;
    await social().safety.update(LAIA, { ...settings, reposts: 'seguidores' });
    await expect(social().reposts.create(MARTA, post.id, null)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await social().follows.follow(MARTA, LAIA);
    await social().reposts.create(MARTA, post.id, null);
    await makePrivate(LAIA);
    await expect(social().reposts.create(JORDI, post.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await social().reposts.list(AINA, MARTA)).reposts).toEqual([]);
  });
});

describe('Buscar (SOC-30)', () => {
  test('un guion bajo o un tanto por ciento se buscan tal cual', async () => {
    await publish(MARTA, { caption: '#nadal_2026', location: 'Bar 100% nata' });
    await publish(MARTA, { caption: '#nadalx2026', location: 'Bar 1000 nata' });
    expect((await social().search.search(LAIA, '#nadal_')).tags.map((t) => t.tag)).toEqual([
      'nadal_2026',
    ]);
    expect((await social().search.search(LAIA, '100%')).places.map((p) => p.name)).toEqual([
      'Bar 100% nata',
    ]);
  });
});

describe('Colaboraciones (SOC-16)', () => {
  test('la coautora acepta desde Actividad y la publicación sale en los dos perfiles', async () => {
    const post = await publish(MARTA, { caption: 'Juntas' });
    await social().collaborations.set(MARTA, post.id, [LAIA]);
    const activity = await social().activity.get(LAIA);
    expect(activity.items[0]).toMatchObject({ kind: 'collab', postId: post.id });
    expect(ids(await social().posts.byAuthor(JORDI, LAIA))).toEqual([]);

    await social().collaborations.answer(LAIA, post.id, true);
    expect(ids(await social().posts.byAuthor(JORDI, LAIA))).toEqual([post.id]);
    expect((await social().posts.get(JORDI, post.id)).collaborators.map((c) => c.username)).toEqual(
      ['laiagiro'],
    );
    await social().collaborations.answer(LAIA, post.id, false);
    expect(ids(await social().posts.byAuthor(JORDI, LAIA))).toEqual([]);
  });

  test('la coautoría no sale en el otro perfil para quien tiene bloqueo con la autora (SEG-15)', async () => {
    const post = await publish(MARTA, { caption: 'Juntas' });
    await social().collaborations.set(MARTA, post.id, [LAIA]);
    await social().collaborations.answer(LAIA, post.id, true);
    env().identity.block(JORDI, MARTA);
    expect(ids(await social().posts.byAuthor(JORDI, LAIA))).toEqual([]);
    expect(ids(await social().posts.byAuthor(AINA, LAIA))).toEqual([post.id]);
  });

  test('una cuenta privada comparte la publicación con quien invita, y con nadie más', async () => {
    await social().profiles.update(MARTA, {
      ...{ displayName: null, bio: '', link: null },
      ...{ private: true, showVerified: true, aiAccount: false },
    });
    const post = await publish(MARTA, { caption: 'Juntas' });
    const photo = post.media[0]!.id;
    await social().collaborations.set(MARTA, post.id, [LAIA]);
    expect((await social().posts.get(LAIA, post.id)).id).toBe(post.id);
    await expect(social().media.poster(LAIA, photo)).resolves.toBeDefined();
    await social().collaborations.answer(LAIA, post.id, true);
    expect(ids(await social().posts.byAuthor(LAIA, LAIA))).toEqual([post.id]);
    // Quien no sigue a la autora ni la ve ni la encuentra contada en el perfil de la coautora.
    expect((await social().profiles.byUsername(LAIA, 'laiagiro')).counts.posts).toBe(1);
    expect((await social().profiles.byUsername(JORDI, 'laiagiro')).counts.posts).toBe(0);
    await expect(social().media.poster(JORDI, photo)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await social().collaborations.answer(LAIA, post.id, false);
    await expect(social().posts.get(LAIA, post.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('solo invita el autor, a otras cuentas, y nadie responde por otra', async () => {
    const post = await publish(MARTA);
    await expect(social().collaborations.set(LAIA, post.id, [JORDI])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(social().collaborations.set(MARTA, post.id, [MARTA])).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(social().collaborations.answer(JORDI, post.id, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    env().identity.block(MARTA, AINA);
    await expect(social().collaborations.set(MARTA, post.id, [AINA])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Etiquetas del perfil (SOC-30)', () => {
  test('salen las publicaciones visibles que mencionan a la cuenta', async () => {
    const post = await publish(JORDI, { caption: 'Con @laiagiro' });
    await publish(JORDI, { caption: 'Sin nadie' });
    expect(ids(await social().posts.tagged(MARTA, LAIA))).toEqual([post.id]);
    await makePrivate(JORDI);
    expect(ids(await social().posts.tagged(MARTA, LAIA))).toEqual([]);
  });
});

describe('Archivo (SOC-33)', () => {
  test('lo archivado desaparece para todos y solo su autora lo ve en el archivo', async () => {
    const post = await publish(MARTA, { caption: '#viajes' });
    await social().reposts.create(LAIA, post.id, null);
    later(HOUR);
    await social().posts.setArchived(MARTA, post.id, true);
    await expect(social().posts.get(LAIA, post.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(social().media.open(LAIA, post.media[0]!.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(social().media.open(MARTA, post.media[0]!.id)).resolves.toBeTruthy();
    expect(ids(await social().posts.byAuthor(MARTA, MARTA))).toEqual([]);
    expect(ids(await social().feed.feed(LAIA, 'para-ti'))).toEqual([]);
    expect((await social().reposts.list(JORDI, LAIA)).reposts).toEqual([]);
    expect(ids(await social().posts.archive(MARTA))).toEqual([post.id]);
    expect((await social().profiles.own(MARTA)).counts.posts).toBe(0);

    await social().posts.setArchived(MARTA, post.id, false);
    expect(ids(await social().posts.byAuthor(LAIA, MARTA))).toEqual([post.id]);
    await expect(social().posts.setArchived(LAIA, post.id, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('las publicaciones que etiquetan un restaurante salen en su página, sin las de cuentas bloqueadas (SOC-21, SOC-23)', async () => {
    const tag: LumenTagRef = { kind: 'restaurante', id: '01900000-0000-7000-8000-0000000004c1' };
    const base = { caption: '', location: null, hideLikes: false, aiGenerated: false, music: null };
    const publishTagged = async (author: string, lumenTag: LumenTagRef | null) =>
      social().posts.create(
        author,
        { ...base, mediaIds: [(await uploadPhoto(social(), author)).id] },
        lumenTag && { ...lumenTag, label: 'Can Segre' },
      );
    const tagged = await publishTagged(LAIA, tag);
    await publishTagged(LAIA, null);
    await publishTagged(JORDI, { ...tag, kind: 'oferta' });
    expect(tagged.lumenTag).toEqual({ ...tag, label: 'Can Segre' });
    const page = await social().feed.lumenTagged(MARTA, tag);
    expect(page.posts.map((p) => p.id)).toEqual([tagged.id]);

    // El local cambia de nombre: lo ya publicado lo dice también, y lo de otro tipo con ese id no.
    await social().posts.renameTag({ ...tag, label: 'Casa Segre' });
    const renamed = await social().feed.lumenTagged(MARTA, tag);
    expect(renamed.posts[0]?.lumenTag).toEqual({ ...tag, label: 'Casa Segre' });
    const offer = await social().feed.lumenTagged(MARTA, { ...tag, kind: 'oferta' });
    expect(offer.posts[0]?.lumenTag?.label).toBe('Can Segre');
  });
});
