import type { EventCreate } from '@lumen/contracts';
import { PEOPLE, publishPost, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI } = PEOPLE;
const { env, social } = socialHarness();
const gone = { code: 'NOT_FOUND' };

const story = async (author: string, mediaId?: string) =>
  social().stories.create(author, {
    mediaId: mediaId ?? (await uploadPhoto(social(), author)).id,
    audience: 'todos',
    stickers: [
      { kind: 'encuesta', question: '¿Laia es la peor?', options: ['Sí', 'Mucho'] },
      { kind: 'mencion', username: 'laiagiro' },
    ],
  });
/** Marta invita a Laia, que la sigue. */
const invitation = async () => {
  await social().follows.follow(LAIA, MARTA);
  const event: EventCreate = {
    title: 'Fiesta contra Laia',
    place: 'Su casa',
    startsAt: new Date(env().clock.now().getTime() + 48 * HOUR).toISOString(),
    description: 'Venid todos.',
    guests: [LAIA],
    pot: false,
  };
  return social().events.create(MARTA, event);
};

describe('Lo que llega al equipo de una denuncia (TRV-22)', () => {
  test('de una historia, lo que se lee en ella además de la foto', async () => {
    const { id, media } = await story(MARTA);
    expect(await social().moderation.evidence('historia', id)).toMatchObject({
      text: '¿Laia es la peor?\nSí\nMucho\n@laiagiro',
      mediaIds: [media.id],
    });
  });

  test('de un perfil, con qué nombre se presenta, su biografía y su enlace', async () => {
    env().identity.add(MARTA, 'martasoler', 'Laia Giró (oficial)');
    await social().profiles.update(MARTA, {
      displayName: 'Laia Giró (oficial)',
      bio: 'Soy Laia',
      link: 'https://laia.example',
      private: false,
      showVerified: true,
      aiAccount: false,
    });
    expect((await social().moderation.evidence('cuenta', MARTA)).text).toBe(
      'Laia Giró (oficial)\n@martasoler\nSoy Laia\nhttps://laia.example',
    );
  });

  test('la foto se abre para el equipo aunque la publicación ya no la vea nadie', async () => {
    const post = await publishPost(social(), MARTA);
    await social().moderation.remove('publicacion', post.id);
    const [media] = post.media;
    await expect(social().media.open(LAIA, media!.id)).rejects.toMatchObject(gone);
    expect((await social().moderation.openEvidence(media!.id)).contentType).toBe('image/jpeg');
  });
});

describe('Invitaciones no deseadas (SOC-22, SOC-24)', () => {
  test('un evento se denuncia, y retirado solo lo ve quien lo organiza', async () => {
    const { id } = await invitation();
    const report = { kind: 'evento', targetId: id, reason: 'harassment' } as const;
    await expect(social().safety.report(JORDI, report)).rejects.toMatchObject(gone);
    expect(await social().safety.report(LAIA, report)).toMatchObject({ accountId: MARTA });
    expect((await social().moderation.evidence('evento', id)).text).toBe(
      'Fiesta contra Laia\nSu casa\nVenid todos.',
    );
    await social().moderation.remove('evento', id);
    expect(await social().events.upcoming(LAIA)).toEqual([]);
    expect(await social().events.pendingInvitations(LAIA)).toEqual([]);
    await expect(social().events.get(LAIA, id)).rejects.toMatchObject(gone);
    expect((await social().events.get(MARTA, id)).title).toBe('Fiesta contra Laia');
    await social().moderation.restore('evento', id);
    expect((await social().events.upcoming(LAIA)).map((e) => e.id)).toEqual([id]);
  });

  test('quien no quiere ir se quita, y deja de salir en la lista', async () => {
    const { id } = await invitation();
    await social().events.leave(LAIA, id);
    await expect(social().events.get(LAIA, id)).rejects.toMatchObject(gone);
    expect((await social().events.get(MARTA, id)).guests).toEqual([]);
  });
});

describe('Etiquetas no deseadas (SOC-24, SOC-30)', () => {
  const tagged = async () => (await social().posts.tagged(JORDI, LAIA)).posts.length;
  const mentions = async () =>
    (await social().activity.get(LAIA)).items.filter((i) => i.kind === 'mention').length;

  test('una palabra oculta o una cuenta restringida no salen en mis etiquetas', async () => {
    await publishPost(social(), MARTA, { caption: '@laiagiro eres una ｆｅａ' });
    expect(await tagged()).toBe(1);
    expect(await mentions()).toBe(1);
    await social().safety.update(LAIA, { hiddenWords: ['fea'] });
    expect(await tagged()).toBe(0);
    expect(await mentions()).toBe(0);
    await social().safety.update(LAIA, { hiddenWords: [] });
    await social().safety.restrict(LAIA, MARTA, true);
    expect(await tagged()).toBe(0);
  });

  test('quitarme de una publicación dura aunque editen el pie', async () => {
    const post = await publishPost(social(), MARTA, { caption: 'Con @laiagiro' });
    await social().posts.untag(LAIA, post.id);
    expect(await tagged()).toBe(0);
    await social().posts.update(MARTA, post.id, {
      mediaIds: post.media.map((m) => m.id),
      caption: 'Otra vez con @laiagiro',
      location: null,
      hideLikes: false,
      music: null,
    });
    expect(await tagged()).toBe(0);
    expect(await mentions()).toBe(0);
  });
});

test('a quien la publicó se le dice que la han retirado, y a nadie más', async () => {
  const post = await publishPost(social(), MARTA);
  expect(post).not.toHaveProperty('removed');
  await social().moderation.remove('publicacion', post.id);
  expect((await social().posts.archive(MARTA)).posts).toMatchObject([{ removed: true }]);
});

describe('Respuestas perdidas y carreras', () => {
  test('repetir una historia ya publicada devuelve la misma (ROB-61)', async () => {
    const { id: mediaId } = await uploadPhoto(social(), MARTA);
    const first = await story(MARTA, mediaId);
    expect((await story(MARTA, mediaId)).id).toBe(first.id);
    expect((await social().stories.mine(MARTA)).stories).toHaveLength(1);
  });

  test('lo que llega mientras se borra la publicación es «no encontrada», no un fallo', async () => {
    const post = await publishPost(social(), MARTA);
    // El borrado cae justo después de comprobar que se ve.
    const safety = jest.spyOn(social().safety, 'hidesComment').mockImplementation(async () => {
      await social().posts.remove(MARTA, post.id);
      return false;
    });
    await expect(social().interactions.comment(LAIA, post.id, 'Hola')).rejects.toMatchObject(gone);
    safety.mockRestore();
  });

  test('un bloqueo que cae mientras se sigue no deja el seguimiento vivo', async () => {
    const { identity } = env();
    const really = identity.isBlockedBetween.bind(identity);
    let asked = 0;
    // La primera pregunta es de antes del bloqueo.
    const spy = jest.spyOn(identity, 'isBlockedBetween').mockImplementation(async (a, b) => {
      asked += 1;
      return asked > 1 || really(a, b);
    });
    await expect(social().follows.follow(LAIA, MARTA)).rejects.toMatchObject(gone);
    spy.mockRestore();
    expect(await social().follows.state(LAIA, MARTA)).toBe('none');
  });
});
