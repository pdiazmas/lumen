import { PEOPLE, publishPost, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();

const dinner = (host: string, guests: string[], pot = true) =>
  social().events.create(host, {
    ...{ title: 'Cena', place: 'Lleida', description: '', guests, pot },
    startsAt: new Date(env().clock.now().getTime() + 48 * HOUR).toISOString(),
  });
const payment = { id: '01900000-0000-7000-8000-0000000000c1', amountCents: 1500 };
const story = async (author: string) =>
  social().stories.create(author, {
    mediaId: (await uploadPhoto(social(), author)).id,
    audience: 'todos',
    stickers: [
      { kind: 'encuesta', question: '¿Mar?', options: ['Sí', 'No'] },
      { kind: 'pregunta', prompt: '¿Dónde?' },
    ],
  });
const notices = async (accountId: string) =>
  (await social().center.notices!({ accountId, sessionId: 's' })).map((n) => n.kind);

describe('La copia de los datos no lleva lo de otras personas (NUC-17)', () => {
  test('ni invitados ni coautores ajenos, ni quién me denunció, ni quién me ocultó', async () => {
    await social().follows.follow(JORDI, LAIA);
    await dinner(LAIA, [JORDI]);
    const theirs = await publishPost(social(), LAIA);
    await social().collaborations.set(LAIA, theirs.id, [JORDI]);
    await social().safety.report(JORDI, { kind: 'cuenta', targetId: MARTA, reason: 'spam' });
    await social().safety.restrict(LAIA, MARTA, true);
    await social().interactions.comment(MARTA, theirs.id, 'Hola');

    const copy = await social().exportAccount(MARTA);
    expect(copy.eventGuests).toEqual([]);
    expect(copy.coauthors).toEqual([]);
    expect(copy.reports).toEqual([]);
    expect(copy.comments).toHaveLength(1);
    expect(copy.comments![0]).not.toHaveProperty('hidden');
  });
});

describe('La baja de quien ha participado en lo ajeno (NUC-24)', () => {
  test('no quedan votos, respuestas, me gusta de comentarios, restricciones ni su nombre en el bote', async () => {
    await social().follows.follow(LAIA, MARTA);
    const { id: eventId } = await dinner(MARTA, [LAIA]);
    await social().events.recordContribution(LAIA, eventId, payment);
    const post = await publishPost(social(), MARTA);
    const comment = await social().interactions.comment(MARTA, post.id, 'Hola');
    await social().interactions.likeComment(LAIA, comment.id, true);
    const { id: storyId } = await story(MARTA);
    await social().stories.vote(LAIA, storyId, 0);
    await social().stories.answer(LAIA, storyId, 'Cap de Creus');
    await social().safety.restrict(MARTA, LAIA, true);

    await social().purgeAccount(LAIA);
    const left = Object.entries(await social().exportAccount(LAIA));
    expect(left.filter(([, rows]) => (rows as unknown[]).length)).toEqual([]);
    expect((await social().safety.overview(MARTA)).restricted).toBe(0);
  });
});

describe('Eventos: lo de cada cual', () => {
  test('quitarse de un evento no quita a las demás', async () => {
    await social().follows.follow(LAIA, MARTA);
    await social().follows.follow(JORDI, MARTA);
    const { id } = await dinner(MARTA, [LAIA, JORDI], false);
    await social().events.leave(LAIA, id);
    const guests = (await social().events.get(MARTA, id)).guests;
    expect(guests.map((g) => g.profile.accountId)).toEqual([JORDI]);
  });

  test('si quien organiza ya no tiene la cuenta activa, ni se responde (MED-02)', async () => {
    await social().follows.follow(LAIA, MARTA);
    const { id } = await dinner(MARTA, [LAIA]);
    env().identity.frozen.add(MARTA);
    await expect(social().events.reply(LAIA, id, 'voy')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    env().identity.frozen.delete(MARTA);
    expect((await social().events.get(LAIA, id)).answer).toBeNull();
  });
});

describe('A quien restrinjo no me llega (SOC-24)', () => {
  test('ni su me gusta en Actividad ni su invitación en los avisos', async () => {
    await social().follows.follow(MARTA, LAIA);
    const post = await publishPost(social(), MARTA);
    await dinner(LAIA, [MARTA], false);
    await social().interactions.like(LAIA, post.id);
    expect(await notices(MARTA)).toEqual(expect.arrayContaining(['social.like', 'social.event']));
    await social().safety.restrict(MARTA, LAIA, true);
    expect((await social().activity.get(MARTA)).items).toEqual([]);
    expect(await notices(MARTA)).toEqual([]);
  });

  test('ni su solicitud de seguimiento avisa', async () => {
    env().identity.add('01900000-0000-7000-8000-000000000009', 'polserra');
    await social().profiles.update(MARTA, {
      ...{ displayName: null, bio: '', link: null },
      ...{ private: true, showVerified: true, aiAccount: false },
    });
    await social().follows.follow(JORDI, MARTA);
    expect(await notices(MARTA)).toEqual(['social.request']);
    await social().safety.restrict(MARTA, JORDI, true);
    expect(await notices(MARTA)).toEqual([]);
  });

  test('ni sus respuestas a mi historia, ni las que llevan una palabra oculta', async () => {
    const { id } = await story(MARTA);
    await social().stories.answer(LAIA, id, 'Eres fea');
    await social().stories.answer(JORDI, id, 'Cap de Creus');
    await social().stories.answer(AINA, id, 'Lleida');
    await social().safety.restrict(MARTA, JORDI, true);
    await social().safety.update(MARTA, { hiddenWords: ['fea'] });
    const { answers } = await social().stories.insights(MARTA, id);
    expect(answers.map((a) => a.text)).toEqual(['Lleida']);
  });

  test('una misma persona no llena la historia de respuestas', async () => {
    const { id } = await story(MARTA);
    for (let i = 0; i < 5; i++) await social().stories.answer(LAIA, id, `n.º ${i}`);
    await expect(social().stories.answer(LAIA, id, 'otra')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });
});

describe('Etiquetas y coautorías', () => {
  test('quitarme de una publicación no quita a las demás', async () => {
    const post = await publishPost(social(), MARTA, { caption: '@laiagiro @jordimas' });
    await social().posts.untag(LAIA, post.id);
    expect((await social().posts.tagged(MARTA, JORDI)).posts).toHaveLength(1);
    expect((await social().posts.tagged(MARTA, LAIA)).posts).toHaveLength(0);
  });

  test('a quien rechazó firmar no se la vuelve a invitar quitándola y poniéndola', async () => {
    const post = await publishPost(social(), MARTA);
    await social().collaborations.set(MARTA, post.id, [LAIA]);
    await social().collaborations.answer(LAIA, post.id, false);
    await social().collaborations.set(MARTA, post.id, []);
    await social().collaborations.set(MARTA, post.id, [LAIA]);
    expect((await social().activity.get(LAIA)).items).toEqual([]);
  });
});

describe('Coautoría de algo que ya no se ve', () => {
  test('no se acepta firmar una publicación archivada', async () => {
    const post = await publishPost(social(), MARTA);
    await social().collaborations.set(MARTA, post.id, [LAIA]);
    await social().posts.setArchived(MARTA, post.id, true);
    await expect(social().collaborations.answer(LAIA, post.id, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Plazos y cursores', () => {
  test('la limpieza no se lleva una foto recién subida y aún sin publicar', async () => {
    const { id } = await uploadPhoto(social(), MARTA);
    expect(await social().media.purgeOrphans()).toBe(0);
    later(25 * HOUR);
    expect(await social().media.purgeOrphans()).toBe(1);
    expect(id).toBeDefined();
  });

  test('comentarios del mismo instante no se pierden entre páginas', async () => {
    const post = await publishPost(social(), MARTA);
    const at = new Date();
    env().clock.now = () => at;
    for (let i = 0; i < 51; i++) await social().interactions.comment(LAIA, post.id, `n.º ${i}`);
    const first = await social().interactions.list(MARTA, post.id);
    const second = await social().interactions.list(MARTA, post.id, first.next!);
    const bodies = [...first.comments, ...second.comments].map((c) => c.body);
    expect(new Set(bodies).size).toBe(51);
  });
});

const priv = { displayName: null, bio: '', link: null, showVerified: true, aiAccount: false };
const POL = '01900000-0000-7000-8000-000000000005';

describe('Privacidad que no prueba nadie', () => {
  test('el recuento de una etiqueta no cuenta lo que no puedo ver (SOC-02, NUC-19)', async () => {
    await publishPost(social(), LAIA, { caption: '#lleida' });
    await publishPost(social(), JORDI, { caption: '#lleida' });
    await social().profiles.update(LAIA, { ...priv, private: true });
    env().identity.block(JORDI, MARTA);
    expect((await social().feed.hashtag(MARTA, 'lleida')).posts).toBe(0);
  });

  test('bloquear quita los me gusta en comentarios de la otra', async () => {
    const post = await publishPost(social(), JORDI);
    const comment = await social().interactions.comment(MARTA, post.id, 'Hola');
    await social().interactions.likeComment(LAIA, comment.id, true);
    await social().onBlocked(MARTA, LAIA);
    expect((await social().interactions.list(MARTA, post.id)).comments[0]!.likes).toBe(0);
  });

  test('con «ocultar recuentos» tampoco se cuenta al dar me gusta (SOC-27)', async () => {
    const post = await publishPost(social(), LAIA);
    await social().safety.update(MARTA, { hideLikeCounts: true });
    expect(await social().interactions.like(MARTA, post.id)).toEqual({ liked: true, likes: null });
  });

  test('hacer pública la cuenta desde Ajustes acepta las solicitudes (NUC-09)', async () => {
    await social().profiles.mode.write(MARTA, { visibility: 'private' });
    await social().follows.follow(LAIA, MARTA);
    await social().profiles.mode.write(MARTA, { visibility: 'public' });
    expect(await social().follows.state(LAIA, MARTA)).toBe('following');
  });

  test('quien oculta la insignia de verificada no la lleva tampoco en sus publicaciones', async () => {
    env().identity.add(POL, 'polriu', 'Pol Riu', true);
    await social().profiles.update(POL, { ...priv, private: false, showVerified: false });
    const post = await publishPost(social(), POL);
    expect((await social().posts.get(MARTA, post.id)).author.verified).toBe(false);
  });

  test('lo que moderación devuelve vuelve a Explorar aunque tenga denuncias (SOC-36)', async () => {
    const { id } = await publishPost(social(), LAIA);
    for (const reporter of [MARTA, JORDI, AINA]) {
      await social().safety.report(reporter, { kind: 'publicacion', targetId: id, reason: 'spam' });
    }
    env().identity.add(POL, 'polriu');
    const explored = async () => (await social().feed.explore(POL)).posts.map((p) => p.id);
    expect(await explored()).toEqual([]);
    await social().moderation.remove('publicacion', id);
    await social().moderation.restore('publicacion', id);
    expect(await explored()).toEqual([id]);
  });

  test('publicaciones del mismo instante no se pierden entre páginas del feed', async () => {
    const at = new Date();
    env().clock.now = () => at;
    const made = [];
    for (let i = 0; i < 3; i++) made.push((await publishPost(social(), MARTA)).id);
    const first = await social().feed.feed(MARTA, 'siguiendo', undefined, 2);
    const second = await social().feed.feed(MARTA, 'siguiendo', first.next!, 2);
    expect([...first.posts, ...second.posts].map((p) => p.id).sort()).toEqual(made.sort());
  });
});
