import type { Sticker, StoryCreate } from '@lumen/contracts';
import { PEOPLE, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();

const POLL: Sticker = {
  kind: 'encuesta',
  question: '¿Sushi o pizza?',
  options: ['Sushi', 'Pizza'],
};
const QUESTION: Sticker = { kind: 'pregunta', prompt: '¿Qué hago este finde?' };

const share = async (author: string, change: Partial<StoryCreate> = {}) =>
  social().stories.create(author, {
    mediaId: (await uploadPhoto(social(), author)).id,
    audience: 'todos',
    stickers: [],
    ...change,
  });

const makePrivate = (accountId: string) =>
  social().profiles.update(accountId, {
    displayName: null,
    bio: '',
    link: null,
    private: true,
    showVerified: true,
    aiAccount: false,
  });

describe('Historias (SOC-08)', () => {
  test('se ven 24 horas y después solo las ve su autora', async () => {
    await social().follows.follow(MARTA, LAIA);
    const story = await share(LAIA);
    expect(story.expiresAt).toBe(new Date(Date.parse(story.createdAt) + 24 * HOUR).toISOString());
    const tray = await social().stories.tray(MARTA);
    expect(tray.rings.map((r) => [r.author.username, r.seen])).toEqual([['laiagiro', false]]);
    later(24 * HOUR + 1);
    expect((await social().stories.tray(MARTA)).rings).toEqual([]);
    await expect(social().stories.get(MARTA, story.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await social().stories.mine(LAIA)).stories.map((s) => s.id)).toEqual([story.id]);
  });

  test('la fila pone primero las tuyas y después lo que no has visto', async () => {
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(MARTA, JORDI);
    const laia = await share(LAIA);
    later(1000);
    await share(JORDI);
    later(1000);
    await share(MARTA);
    await social().stories.markSeen(MARTA, laia.id);
    const rings = (await social().stories.tray(MARTA)).rings;
    expect(rings.map((r) => [r.author.username, r.seen])).toEqual([
      ['martasoler', true],
      ['jordimas', false],
      ['laiagiro', true],
    ]);
  });

  test('«Mejores amigos» solo llega a la lista y nada se ve con bloqueo o cuenta privada', async () => {
    await social().bestFriends.set(LAIA, [JORDI]);
    const close = await share(LAIA, { audience: 'mejores-amigos' });
    await expect(social().stories.get(JORDI, close.id)).resolves.toMatchObject({
      audience: 'mejores-amigos',
    });
    await expect(social().stories.get(MARTA, close.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await makePrivate(AINA);
    const hidden = await share(AINA);
    await expect(social().stories.get(MARTA, hidden.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    env().identity.block(LAIA, JORDI);
    await expect(social().stories.ofAuthor(JORDI, LAIA)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('encuesta: un voto por persona, resultados al votar y nunca en la propia', async () => {
    const story = await share(LAIA, { stickers: [POLL] });
    expect((await social().stories.get(MARTA, story.id)).poll).toEqual({
      votes: null,
      voted: null,
    });
    const voted = await social().stories.vote(MARTA, story.id, 1);
    expect(voted.poll).toEqual({ votes: [0, 1], voted: 1 });
    await social().stories.vote(MARTA, story.id, 0);
    await social().stories.vote(JORDI, story.id, 0);
    expect((await social().stories.get(LAIA, story.id)).poll).toEqual({
      votes: [1, 1],
      voted: null,
    });
    await expect(social().stories.vote(LAIA, story.id, 0)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(social().stories.vote(AINA, story.id, 5)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('respuestas y vistas solo las ve la autora, sin cuentas bloqueadas', async () => {
    const story = await share(LAIA, { stickers: [QUESTION] });
    await social().stories.markSeen(MARTA, story.id);
    await social().stories.markSeen(JORDI, story.id);
    await social().stories.answer(MARTA, story.id, 'Ir a la playa');
    env().identity.block(LAIA, JORDI);
    const insights = await social().stories.insights(LAIA, story.id);
    expect(insights.viewers.map((p) => p.username)).toEqual(['martasoler']);
    expect(insights.answers.map((a) => [a.author.username, a.text])).toEqual([
      ['martasoler', 'Ir a la playa'],
    ]);
    await expect(social().stories.insights(MARTA, story.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const plain = await share(LAIA);
    await expect(social().stories.answer(MARTA, plain.id, 'Hola')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('las menciones llegan a actividad y una cuenta inexistente impide publicar', async () => {
    const story = await share(LAIA, { stickers: [{ kind: 'mencion', username: 'martasoler' }] });
    const activity = await social().activity.get(MARTA);
    expect(activity.items).toEqual([
      expect.objectContaining({ kind: 'mention', storyId: story.id, postId: null }),
    ]);
    // El aviso lleva a la historia, no a una publicación.
    expect(await social().center.notices!({ accountId: MARTA, sessionId: 's' })).toMatchObject([
      { kind: 'social.mention', ref: story.id, detail: 'historia' },
    ]);
    await expect(
      share(LAIA, { stickers: [{ kind: 'mencion', username: 'nadie' }] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('borrar una historia borra también su foto', async () => {
    const story = await share(LAIA);
    expect(env().blobs.objects.size).toBe(2);
    await expect(social().stories.remove(MARTA, story.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await social().stories.remove(LAIA, story.id);
    expect(env().blobs.objects.size).toBe(0);
    expect((await social().stories.mine(LAIA)).stories).toEqual([]);
  });
});

describe('Destacadas (SOC-09)', () => {
  test('siguen visibles tras las 24 horas y respetan el público de cada historia', async () => {
    await social().bestFriends.set(LAIA, [JORDI]);
    const open = await share(LAIA);
    const close = await share(LAIA, { audience: 'mejores-amigos' });
    const created = await social().highlights.create(LAIA, {
      title: 'Viajes',
      storyIds: [close.id, open.id],
    });
    expect(created).toMatchObject({ title: 'Viajes', count: 2 });
    later(48 * HOUR);
    const forMarta = await social().highlights.list(MARTA, LAIA);
    expect(forMarta.highlights).toEqual([
      expect.objectContaining({ title: 'Viajes', count: 1, cover: open.media.id }),
    ]);
    const forJordi = await social().highlights.get(JORDI, created.id);
    expect(forJordi.stories.map((s) => s.id)).toEqual([close.id, open.id]);
    await expect(social().stories.get(MARTA, open.id)).resolves.toMatchObject({ id: open.id });
    await expect(social().stories.get(MARTA, close.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('solo con historias propias; editar, borrar, y sin historias se va sola', async () => {
    const mine = await share(LAIA);
    const other = await share(MARTA);
    await expect(
      social().highlights.create(LAIA, { title: 'Mezcla', storyIds: [mine.id, other.id] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const highlight = await social().highlights.create(LAIA, {
      title: 'Cocina',
      storyIds: [mine.id],
    });
    await expect(
      social().highlights.update(MARTA, highlight.id, { title: 'X', storyIds: [other.id] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const renamed = await social().highlights.update(LAIA, highlight.id, {
      title: 'Recetas',
      storyIds: [mine.id],
    });
    expect(renamed.title).toBe('Recetas');
    await social().stories.remove(LAIA, mine.id);
    await expect(social().highlights.remove(LAIA, highlight.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const story = await share(LAIA);
    const { id } = await social().highlights.create(LAIA, { title: 'Mar', storyIds: [story.id] });
    await social().highlights.remove(LAIA, id);
    await expect(social().highlights.get(LAIA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('la foto denunciada se guarda aunque se borre la historia o la cuenta (D-273)', async () => {
    const story = await share(LAIA);
    const { id } = await social().safety.report(MARTA, {
      kind: 'historia',
      targetId: story.id,
      reason: 'spam',
    });
    const seen = () => social().moderation.evidence('historia', story.id, [id]);
    const [photo] = (await seen()).mediaIds;
    await social().stories.remove(LAIA, story.id);
    await social().purgeAccount(LAIA);
    await social().purgeAccount(MARTA);
    later(31 * 24 * HOUR);
    await social().safety.purgeExpired(async (refs) => new Set(refs));
    await social().media.purgeOrphans();
    expect((await seen()).mediaIds).toEqual([photo]);
    await expect(social().moderation.openEvidence(photo!)).resolves.toBeDefined();
    await social().safety.purgeExpired(async () => new Set());
    await social().media.purgeOrphans();
    expect((await seen()).mediaIds).toEqual([]);
    expect(env().blobs.objects.size).toBe(0);
  });

  test('borrar la cuenta borra historias, destacadas y fotos', async () => {
    const story = await share(LAIA, { stickers: [POLL] });
    await social().stories.vote(MARTA, story.id, 0);
    await social().highlights.create(LAIA, { title: 'Viajes', storyIds: [story.id] });
    await social().purgeAccount(LAIA);
    expect(env().blobs.objects.size).toBe(0);
    expect((await social().stories.mine(LAIA)).stories).toEqual([]);
    expect((await social().highlights.list(LAIA, LAIA)).highlights).toEqual([]);
  });
});
