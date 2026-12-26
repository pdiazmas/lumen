import { EVENTS_OPEN_MAX, RESTRICTED_MAX, type SafetySettings } from '@lumen/contracts';
import { Readable } from 'node:stream';
import { PEOPLE, publishPost, syntheticVideo, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();
const DAY = 24 * HOUR;

const configure = async (accountId: string, change: Partial<SafetySettings>) => {
  const { settings } = await social().safety.overview(accountId);
  await social().safety.update(accountId, { ...settings, ...change });
};
const dinner = (hours: number) =>
  social().events.create(MARTA, {
    ...{ title: 'Cena', place: 'Lleida', description: '', guests: [LAIA], pot: true },
    startsAt: new Date(env().clock.now().getTime() + hours * HOUR).toISOString(),
  });
const rejects = (action: Promise<unknown>, code = 'NOT_FOUND') =>
  expect(action).rejects.toMatchObject({ code });
const ids = (page: { posts: { id: string }[] }) => page.posts.map((post) => post.id);

describe('Cada cual borra solo lo suyo', () => {
  test('publicación, destacada y colección ajenas no se borran ni se usan', async () => {
    const post = await publishPost(social(), LAIA);
    const story = await social().stories.create(LAIA, {
      ...{ audience: 'todos', stickers: [] },
      mediaId: (await uploadPhoto(social(), LAIA)).id,
    });
    const highlight = await social().highlights.create(LAIA, {
      title: 'Viajes',
      storyIds: [story.id],
    });
    const collection = await social().saves.createCollection(LAIA, 'Recetas');

    await rejects(social().posts.remove(MARTA, post.id));
    await rejects(social().highlights.remove(MARTA, highlight.id));
    await rejects(social().saves.deleteCollection(MARTA, collection.id));
    await rejects(social().saves.save(MARTA, post.id, collection.id));

    expect((await social().posts.get(LAIA, post.id)).media).toHaveLength(1);
    expect((await social().highlights.list(LAIA, LAIA)).highlights).toHaveLength(1);
    expect((await social().saves.overview(LAIA)).collections).toHaveLength(1);
  });

  test('quien comenta borra su comentario en una publicación ajena', async () => {
    const post = await publishPost(social(), MARTA);
    const comment = await social().interactions.comment(LAIA, post.id, 'Ups');
    await social().interactions.deleteComment(LAIA, comment.id);
    expect((await social().interactions.list(MARTA, post.id)).comments).toEqual([]);
  });

  test('el archivo y la coautoría sin aceptar no se enseñan a otras personas', async () => {
    const theirs = await publishPost(social(), LAIA);
    await social().posts.setArchived(LAIA, theirs.id, true);
    expect(ids(await social().posts.archive(MARTA))).toEqual([]);
    const post = await publishPost(social(), LAIA);
    await social().collaborations.set(LAIA, post.id, [JORDI]);
    expect((await social().posts.get(MARTA, post.id)).collaborators).toEqual([]);
  });

  test('el recuento oculto de me gusta solo lo ve la autora, también en el perfil', async () => {
    const post = await publishPost(social(), LAIA, { hideLikes: true });
    await social().interactions.like(JORDI, post.id);
    const likesFor = async (viewer: string) =>
      (await social().posts.byAuthor(viewer, LAIA)).posts.map((p) => p.likes);
    expect(await likesFor(MARTA)).toEqual([null]);
    expect(await likesFor(LAIA)).toEqual([1]);
  });

  test('al borrar la cuenta no queda ninguna fila suya', async () => {
    const mine = await publishPost(social(), MARTA, { caption: '#lleida con @laiagiro' });
    const theirs = await publishPost(social(), LAIA);
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(LAIA, MARTA);
    await social().interactions.like(MARTA, theirs.id);
    const comment = await social().interactions.comment(MARTA, theirs.id, 'Hola @laiagiro');
    await social().interactions.likeComment(MARTA, comment.id, true);
    const { id } = await social().saves.createCollection(MARTA, 'Viajes');
    await social().saves.save(MARTA, theirs.id, id);
    await social().reposts.create(MARTA, theirs.id, null);
    await social().feed.followHashtag(MARTA, 'lleida', true);
    await social().safety.restrict(MARTA, JORDI, true);
    await social().safety.report(MARTA, { kind: 'cuenta', targetId: JORDI, reason: 'spam' });
    await dinner(48);
    await social().collaborations.set(LAIA, theirs.id, [MARTA]);
    await configure(MARTA, { tags: 'nadie' });

    await social().purgeAccount(MARTA);
    const left = Object.entries(await social().exportAccount(MARTA));
    expect(left.filter(([, rows]) => (rows as unknown[]).length)).toEqual([]);
    expect((await social().activity.get(LAIA)).items).toEqual([]);
    await rejects(social().posts.get(MARTA, mine.id));
  });
});

describe('Límites y plazos de Social', () => {
  test('«Limitar interacciones» deja de aplicarse al pasar los días', async () => {
    const post = await publishPost(social(), MARTA);
    await social().safety.limit(MARTA, 7);
    await rejects(social().interactions.comment(LAIA, post.id, 'Hola'), 'FORBIDDEN');
    later(7 * DAY + HOUR);
    await expect(social().interactions.comment(LAIA, post.id, 'Hola')).resolves.toMatchObject({
      hidden: false,
    });
  });

  test('dejar de restringir vuelve a enseñar sus comentarios nuevos, y lo oculto no avisa a nadie', async () => {
    const post = await publishPost(social(), MARTA);
    await social().safety.restrict(MARTA, JORDI, true);
    await social().interactions.comment(JORDI, post.id, 'Mira, @laiagiro');
    expect((await social().activity.get(LAIA)).items).toEqual([]);
    await social().safety.restrict(MARTA, JORDI, false);
    await social().interactions.comment(JORDI, post.id, 'Hola');
    const { comments } = await social().interactions.list(LAIA, post.id);
    expect(comments.map((c) => c.body)).toEqual(['Hola']);
  });

  test('la lista de restringidas tiene tope', async () => {
    for (let i = 0; i < RESTRICTED_MAX; i++) {
      const id = `01900000-0000-7000-8000-2${String(i).padStart(11, '0')}`;
      env().identity.add(id, `restringida${i}`);
      await social().safety.restrict(MARTA, id, true);
    }
    await rejects(social().safety.restrict(MARTA, LAIA, true), 'VALIDATION_FAILED');
  });

  test('con «Estándar», tres denuncias distintas sacan un reel de Reels y de Explorar', async () => {
    const video = await social().media.uploadVideo(LAIA, Readable.from([await syntheticVideo(2)]), {
      filtro: 'normal',
      inicio: 0,
    });
    const { id } = await social().posts.create(LAIA, {
      ...{ mediaIds: [video.id], caption: '', location: null, music: null },
      ...{ hideLikes: false, aiGenerated: false },
    });
    const viewer = '01900000-0000-7000-8000-000000000005';
    env().identity.add(viewer, 'polriu');
    const shown = async () => [
      ...ids(await social().feed.reels(viewer)),
      ...ids(await social().feed.explore(viewer)),
    ];
    for (const reporter of [MARTA, JORDI, AINA]) {
      expect(await shown()).toEqual([id, id]);
      await social().safety.report(reporter, { kind: 'publicacion', targetId: id, reason: 'spam' });
    }
    expect(await shown()).toEqual([]);
    await configure(viewer, { sensitive: 'mas' });
    expect(await shown()).toEqual([id, id]);
  });

  test('Actividad mira 30 días atrás, «Para ti» se completa con lo anterior e Inicio no cuenta lo archivado', async () => {
    await social().follows.follow(MARTA, LAIA);
    const post = await publishPost(social(), LAIA, { caption: 'Con @martasoler' });
    const viewer = { accountId: MARTA, sessionId: 's' };
    expect(await social().center.homeItems!(viewer)).toHaveLength(1);
    await social().posts.setArchived(LAIA, post.id, true);
    expect(await social().center.homeItems!(viewer)).toEqual([]);
    await social().posts.setArchived(LAIA, post.id, false);
    later(29 * DAY);
    expect((await social().activity.get(MARTA)).items).toHaveLength(1);
    expect(ids(await social().feed.feed(MARTA, 'para-ti'))).toEqual([post.id]);
    later(2 * DAY);
    expect((await social().activity.get(MARTA)).items).toEqual([]);
    expect(ids(await social().feed.feed(MARTA, 'para-ti'))).toEqual([post.id]);
  });
});

describe('Bote y topes de los eventos (SOC-22)', () => {
  beforeEach(() => social().follows.follow(LAIA, MARTA));

  test('un evento con bote ya empezado no admite dinero ni respuestas', async () => {
    const { id } = await dinner(48);
    await expect(social().events.potTarget(LAIA, id)).resolves.toMatchObject({ hostId: MARTA });
    later(48 * HOUR + 1000);
    await rejects(social().events.potTarget(LAIA, id), 'CONFLICT');
    await rejects(social().events.reply(LAIA, id, 'voy'), 'CONFLICT');
  });

  test('cancelar cambia el aviso de la invitación por el de cancelado, y lo puesto en el bote sigue anotado', async () => {
    const { id } = await dinner(48);
    const payment = { id: '01900000-0000-7000-8000-0000000000b1', amountCents: 1500 };
    await social().events.recordContribution(LAIA, id, payment);
    const notices = () => social().center.notices!({ accountId: LAIA, sessionId: 's' });
    expect(await notices()).toHaveLength(1);
    await social().events.cancel(MARTA, id);
    expect(await notices()).toMatchObject([{ kind: 'social.eventCancelled' }]);
    expect(await social().events.get(MARTA, id)).toMatchObject({
      cancelled: true,
      pot: { totalCents: 1500 },
    });
  });

  test('solo cuentan para el tope los eventos abiertos', async () => {
    const events = [];
    for (let i = 0; i < EVENTS_OPEN_MAX; i++) events.push(await dinner(48 + i));
    await rejects(dinner(100), 'CONFLICT');
    await social().events.cancel(MARTA, events[0]!.id);
    await expect(dinner(100)).resolves.toMatchObject({ hosting: true });
  });
});
