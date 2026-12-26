import type { StoryCreate } from '@lumen/contracts';
import { PEOPLE, publishPost, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();

const share = async (author: string, change: Partial<StoryCreate> = {}) => {
  const { id } = await uploadPhoto(social(), author);
  return social().stories.create(author, {
    ...{ mediaId: id, audience: 'todos', stickers: [] },
    ...change,
  });
};
const setPrivate = (accountId: string, isPrivate: boolean) =>
  social().profiles.update(accountId, {
    ...{ displayName: null, bio: 'Lleida', link: null },
    ...{ private: isPrivate, showVerified: true, aiAccount: false },
  });
const highlight = (ownerId: string, storyId: string) =>
  social().highlights.create(ownerId, { title: 'Viajes', storyIds: [storyId] });
const invite = (hostId: string, guests: string[]) =>
  social().events.create(hostId, {
    ...{ title: 'Cena', place: 'Lleida', description: '', guests, pot: false },
    startsAt: new Date(env().clock.now().getTime() + 48 * HOUR).toISOString(),
  });
const rejects = (action: Promise<unknown>, code = 'NOT_FOUND') =>
  expect(action).rejects.toMatchObject({ code });
const ids = (list: { id: string }[]) => list.map((item) => item.id);

describe('Bloqueos en Social (NUC-19)', () => {
  test('con un bloqueo no se puede seguir, mirar listas, reaccionar, guardar, denunciar ni invitar', async () => {
    const post = await publishPost(social(), LAIA);
    const comment = await social().interactions.comment(LAIA, post.id, 'Hola');
    await social().follows.follow(LAIA, MARTA);
    env().identity.block(LAIA, MARTA);

    await rejects(social().follows.follow(MARTA, LAIA));
    await rejects(social().follows.list(MARTA, LAIA, 'followers'));
    await rejects(social().interactions.like(MARTA, post.id));
    await rejects(social().interactions.likeComment(MARTA, comment.id, true));
    await rejects(social().saves.save(MARTA, post.id, null));
    for (const [kind, targetId] of [
      ['publicacion', post.id],
      ['comentario', comment.id],
    ] as const) {
      await rejects(social().safety.report(MARTA, { kind, targetId, reason: 'spam' }));
    }
    await rejects(invite(MARTA, [LAIA]));
    // Rechazar no basta: tampoco queda el me gusta guardado.
    expect((await social().posts.get(LAIA, post.id)).likes).toBe(0);
  });

  test('bloquear quita reposts, coautorías, restricciones e invitaciones en los dos sentidos', async () => {
    for (const [me, other] of [
      [MARTA, LAIA],
      [LAIA, MARTA],
    ] as const) {
      const theirs = await publishPost(social(), other, { caption: 'Juntas' });
      await social().reposts.create(me, theirs.id, null);
      await social().collaborations.set(other, theirs.id, [me]);
      await social().collaborations.answer(me, theirs.id, true);
      await social().safety.restrict(me, other, true);
      await social().follows.follow(me, other);
      await invite(other, [me]);
    }
    await social().onBlocked(MARTA, LAIA);
    for (const accountId of [MARTA, LAIA]) {
      expect(await social().exportAccount(accountId)).toMatchObject({
        ...{ reposts: [], collaborations: [], restricted: [], following: [] },
        eventInvitations: [],
      });
    }
  });

  test('lo de una cuenta bloqueada sale de historias, destacadas, Actividad e Inicio', async () => {
    const viewer = { accountId: MARTA, sessionId: 's' };
    const post = await publishPost(social(), MARTA);
    await social().follows.follow(MARTA, LAIA);
    const { id } = await highlight(LAIA, (await share(LAIA)).id);
    await publishPost(social(), LAIA, { caption: 'Con @martasoler' });
    await social().interactions.like(LAIA, post.id);
    await social().interactions.comment(LAIA, post.id, 'Hola');
    expect((await social().stories.tray(MARTA)).rings).toHaveLength(1);
    expect((await social().activity.get(MARTA)).items).toHaveLength(3);
    expect(await social().center.homeItems!(viewer)).toHaveLength(1);

    env().identity.block(MARTA, LAIA);
    expect((await social().stories.tray(MARTA)).rings).toEqual([]);
    expect((await social().activity.get(MARTA)).items).toEqual([]);
    expect(await social().center.homeItems!(viewer)).toEqual([]);
    await rejects(social().highlights.list(MARTA, LAIA));
    await rejects(social().highlights.get(MARTA, id));
  });

  test('una mención hecha durante un bloqueo no avisa ni al quitarlo', async () => {
    env().identity.block(LAIA, MARTA);
    await publishPost(social(), MARTA, { caption: 'Con @laiagiro y @martasoler' });
    env().identity.blocks.clear();
    expect((await social().activity.get(LAIA)).items).toEqual([]);
    expect((await social().activity.get(MARTA)).items).toEqual([]);
  });

  test('lo de una cuenta que ya no se ve tampoco se cuenta', async () => {
    const viewer = { accountId: MARTA, sessionId: 's' };
    const post = await publishPost(social(), JORDI);
    await publishPost(social(), LAIA, { caption: '#lleida' });
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(LAIA, JORDI);
    await social().interactions.comment(LAIA, post.id, 'Hola');
    const seen = async () => ({
      followers: (await social().profiles.byUsername(MARTA, 'jordimas')).counts.followers,
      comments: (await social().posts.get(MARTA, post.id)).comments,
      tagged: (await social().feed.hashtagPosts(MARTA, 'lleida', 'recientes')).posts.length,
      home: (await social().center.homeItems!(viewer)).length,
    });
    expect(await seen()).toEqual({ followers: 1, comments: 1, tagged: 1, home: 1 });
    env().identity.frozen.add(LAIA);
    expect(await seen()).toEqual({ followers: 0, comments: 0, tagged: 0, home: 0 });
    // Ella sí se ve a sí misma.
    expect((await social().posts.get(LAIA, post.id)).comments).toBe(1);
  });

  test('con la cuenta congelada, su contenido y su foto de perfil no se abren', async () => {
    const face = await uploadPhoto(social(), LAIA);
    await social().profiles.setPhoto(LAIA, face.id);
    const post = await publishPost(social(), LAIA);
    env().identity.frozen.add(LAIA);
    await rejects(social().interactions.like(MARTA, post.id));
    await rejects(social().media.open(MARTA, post.media[0]!.id));
    await rejects(social().media.poster(MARTA, post.media[0]!.id));
    await rejects(social().media.open(MARTA, face.id));
  });
});

describe('Cuentas privadas (SOC-02)', () => {
  test('una solicitud sin aceptar no abre nada ni cuenta como seguidora', async () => {
    await setPrivate(LAIA, true);
    await publishPost(social(), LAIA, { caption: '#lleida' });
    await highlight(LAIA, (await share(LAIA)).id);
    expect(await social().follows.follow(MARTA, LAIA)).toBe('requested');

    expect((await social().feed.feed(MARTA, 'para-ti')).posts).toEqual([]);
    expect((await social().feed.hashtagPosts(MARTA, 'lleida', 'recientes')).posts).toEqual([]);
    expect((await social().stories.tray(MARTA)).rings).toEqual([]);
    await rejects(social().highlights.list(MARTA, LAIA));
    await rejects(social().posts.tagged(MARTA, LAIA), 'FORBIDDEN');
    await rejects(social().reposts.list(MARTA, LAIA), 'FORBIDDEN');
    await rejects(invite(LAIA, [MARTA]), 'FORBIDDEN');
    expect((await social().profiles.own(LAIA)).counts.followers).toBe(0);
  });

  test('editar el perfil sin dejar de ser privada no acepta solicitudes', async () => {
    await setPrivate(LAIA, true);
    await social().follows.follow(MARTA, LAIA);
    await setPrivate(LAIA, true);
    expect(await social().follows.state(MARTA, LAIA)).toBe('requested');
  });

  test('aceptar exige una solicitud y rechazar no quita a quien ya te sigue', async () => {
    await rejects(social().follows.accept(LAIA, MARTA));
    await social().follows.follow(MARTA, LAIA);
    await social().follows.decline(LAIA, MARTA);
    expect(await social().follows.state(MARTA, LAIA)).toBe('following');
  });

  test('ni quien la sigue repostea lo suyo, y lo guardado se oculta al dejar de seguirla', async () => {
    const post = await publishPost(social(), LAIA);
    await social().follows.follow(MARTA, LAIA);
    await social().saves.save(MARTA, post.id, null);
    await setPrivate(LAIA, true);
    await rejects(social().reposts.create(MARTA, post.id, null), 'FORBIDDEN');
    expect(ids((await social().saves.list(MARTA)).posts)).toEqual([post.id]);
    await social().follows.unfollow(MARTA, LAIA);
    expect((await social().saves.list(MARTA)).posts).toEqual([]);
  });
});

describe('Público y caducidad de las historias (SOC-08, SOC-09)', () => {
  test('en la fila y el perfil, «Mejores amigos» solo sale a la lista, y deja de salir al quitarte', async () => {
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(JORDI, LAIA);
    await social().bestFriends.set(LAIA, [JORDI]);
    const close = await share(LAIA, { audience: 'mejores-amigos' });
    const seenBy = async (viewer: string) => [
      ...(await social().stories.tray(viewer)).rings.flatMap((ring) => ids(ring.stories)),
      ...ids((await social().stories.ofAuthor(viewer, LAIA)).stories),
    ];
    expect(await seenBy(MARTA)).toEqual([]);
    await rejects(social().media.open(MARTA, close.media.id));
    expect(await seenBy(JORDI)).toEqual([close.id, close.id]);
    await social().bestFriends.set(LAIA, [AINA]);
    expect(await seenBy(JORDI)).toEqual([]);
    await rejects(social().media.open(JORDI, close.media.id));
  });

  test('caduca justo a las 24 horas', async () => {
    const now = env().clock.now();
    env().clock.now = () => new Date(now.getTime() + env().clock.offsetMs);
    await social().follows.follow(MARTA, LAIA);
    const story = await share(LAIA);
    later(24 * HOUR - 1);
    expect((await social().stories.get(MARTA, story.id)).id).toBe(story.id);
    later(1);
    await rejects(social().stories.get(MARTA, story.id));
    expect((await social().stories.tray(MARTA)).rings).toEqual([]);
  });

  test('en una destacada se ve, pero ya no se vota', async () => {
    const story = await share(LAIA, {
      stickers: [{ kind: 'encuesta', question: '¿Mar?', options: ['Sí', 'No'] }],
    });
    await highlight(LAIA, story.id);
    later(25 * HOUR);
    await rejects(social().stories.vote(MARTA, story.id, 0), 'VALIDATION_FAILED');
  });

  test('una historia retirada por moderación solo la ve su autora, también en destacadas', async () => {
    await social().follows.follow(MARTA, LAIA);
    const story = await share(LAIA);
    const { id } = await highlight(LAIA, story.id);
    await social().moderation.remove('historia', story.id);
    await rejects(social().stories.get(MARTA, story.id));
    await rejects(social().media.open(MARTA, story.media.id));
    await rejects(social().highlights.get(MARTA, id));
    expect((await social().stories.tray(MARTA)).rings).toEqual([]);
    expect((await social().highlights.list(MARTA, LAIA)).highlights).toEqual([]);
    expect(ids((await social().stories.tray(LAIA)).rings[0]!.stories)).toEqual([story.id]);
    expect((await social().highlights.get(LAIA, id)).count).toBe(1);
  });
});
