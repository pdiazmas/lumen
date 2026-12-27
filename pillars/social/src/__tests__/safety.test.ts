import { containsWord, type PostCreate, type SafetySettings } from '@lumen/contracts';
import { PEOPLE, publishPost } from '../testing';
import { socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI } = PEOPLE;
const { env, social, later } = socialHarness();
const DAY = 24 * 3600_000;

const publish = (author: string, change: Partial<PostCreate> = {}) =>
  publishPost(social(), author, change);
const configure = async (accountId: string, change: Partial<SafetySettings>) => {
  await social().safety.update(accountId, change);
};
const bodies = async (viewer: string, postId: string) =>
  (await social().interactions.list(viewer, postId)).comments.map((c) => c.body);

describe('Controles de seguridad (SOC-24)', () => {
  test('cambiar un ajuste no toca los demás', async () => {
    await configure(MARTA, { hiddenWords: ['tonta'], tags: 'nadie' });
    await Promise.all([
      configure(MARTA, { comments: 'seguidores' }),
      configure(MARTA, { hideLikeCounts: true }),
    ]);
    expect((await social().safety.overview(MARTA)).settings).toMatchObject({
      hiddenWords: ['tonta'],
      tags: 'nadie',
      comments: 'seguidores',
      hideLikeCounts: true,
    });
  });

  test('una palabra oculta no salta dentro de otra, pero sí en plural y con tilde', () => {
    expect(containsWord('El reputado cocinero', ['puta'])).toBe(false);
    expect(containsWord('Menudas TONTÁS', ['tonta'])).toBe(true);
    expect(containsWord('Mira 🤡', ['🤡'])).toBe(true);
    // Lo escrito por la persona no se lee como una expresión regular.
    expect(containsWord('hola', ['.*'])).toBe(false);
  });

  test('palabras ocultas y restringidos: el comentario solo lo ven quien lo escribe y la autora', async () => {
    const post = await publish(MARTA);
    await configure(MARTA, { hiddenWords: ['tonta'] });
    await social().interactions.comment(LAIA, post.id, 'Eres TONTÁ');
    await social().safety.restrict(MARTA, JORDI, true);
    await social().interactions.comment(JORDI, post.id, 'Hola @martasoler');
    await social().interactions.comment(LAIA, post.id, 'Preciosa');

    expect(await bodies(LAIA, post.id)).toEqual(['Eres TONTÁ', 'Preciosa']);
    expect(await bodies(JORDI, post.id)).toEqual(['Hola @martasoler', 'Preciosa']);
    const own = (await social().interactions.list(MARTA, post.id)).comments;
    expect(own.map((c) => c.hidden)).toEqual([true, true, false]);
    const activity = await social().activity.get(MARTA);
    expect(activity.items.map((i) => i.kind)).toEqual(['comment']);
    expect((await social().safety.restrictedList(MARTA)).accounts.map((a) => a.username)).toEqual([
      'jordimas',
    ]);
  });

  test('quién puede comentar y limitar interacciones a seguidores de hace más de 7 días', async () => {
    const post = await publish(MARTA);
    await configure(MARTA, { comments: 'seguidores' });
    await expect(social().interactions.comment(LAIA, post.id, 'Hola')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await social().follows.follow(LAIA, MARTA);
    await social().interactions.comment(LAIA, post.id, 'Hola');

    const overview = await social().safety.limit(MARTA, 7);
    expect(overview.limitUntil).not.toBeNull();
    await expect(social().interactions.comment(LAIA, post.id, 'Otra')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    later(8 * DAY);
    expect((await social().safety.overview(MARTA)).limitUntil).toBeNull();
    await social().safety.limit(MARTA, 7);
    await social().interactions.comment(LAIA, post.id, 'Ya puedo');
    await social().interactions.comment(MARTA, post.id, 'Gracias');
  });

  test('quién puede etiquetarte y ocultar recuentos de me gusta', async () => {
    await configure(LAIA, { tags: 'nadie' });
    await publish(MARTA, { caption: 'Con @laiagiro' });
    expect((await social().activity.get(LAIA)).items).toEqual([]);

    // Lo archivado no se puede abrir: su mención deja de avisar mientras lo esté.
    await configure(LAIA, { tags: 'todos' });
    const tagged = await publish(MARTA, { caption: 'Otra con @laiagiro' });
    expect((await social().activity.get(LAIA)).items).toHaveLength(1);
    await social().posts.setArchived(MARTA, tagged.id, true);
    expect((await social().activity.get(LAIA)).items).toEqual([]);

    const post = await publish(MARTA);
    await social().interactions.like(JORDI, post.id);
    await configure(LAIA, { hideLikeCounts: true });
    expect((await social().posts.get(LAIA, post.id)).likes).toBeNull();
    expect((await social().posts.get(MARTA, post.id)).likes).toBe(1);
  });

  test('denunciar: solo lo que se ve, nunca a una misma y una sola vez', async () => {
    const post = await publish(MARTA);
    const comment = await social().interactions.comment(LAIA, post.id, 'Spam');
    const first = await social().safety.report(JORDI, {
      kind: 'comentario',
      targetId: comment.id,
      reason: 'spam',
    });
    const again = await social().safety.report(JORDI, {
      kind: 'comentario',
      targetId: comment.id,
      reason: 'spam',
    });
    expect(again).toEqual(first);
    expect(first.accountId).toBe(LAIA);
    await expect(
      social().safety.report(MARTA, { kind: 'publicacion', targetId: post.id, reason: 'other' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      social().safety.report(JORDI, { kind: 'cuenta', targetId: post.id, reason: 'spam' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('Cuenta con IA (SOC-25)', () => {
  test('la marca se guarda en el perfil', async () => {
    const profile = await social().profiles.update(MARTA, {
      displayName: null,
      bio: '',
      link: null,
      private: false,
      showVerified: true,
      aiAccount: true,
    });
    expect(profile.aiAccount).toBe(true);
  });
});

describe('Moderación (TRV-07)', () => {
  test('retirar oculta la publicación a los demás, su autora no la puede mostrar y se devuelve', async () => {
    const post = await publish(MARTA, { caption: 'Sorteo de entradas' });
    await social().moderation.remove('publicacion', post.id);
    await expect(social().posts.get(LAIA, post.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(social().posts.setArchived(MARTA, post.id, false)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await social().moderation.evidence('publicacion', post.id)).toMatchObject({
      text: 'Sorteo de entradas',
    });
    await social().moderation.restore('publicacion', post.id);
    expect((await social().posts.get(LAIA, post.id)).id).toBe(post.id);
  });

  test('lo que su autora tenía archivado, o un filtro oculto, vuelve como estaba (MED-04)', async () => {
    const post = await publish(MARTA, { caption: 'Solo para mí' });
    await social().posts.setArchived(MARTA, post.id, true);
    await social().moderation.remove('publicacion', post.id);
    await social().moderation.restore('publicacion', post.id);
    await expect(social().posts.get(LAIA, post.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await social().posts.archive(MARTA)).posts.map((p) => p.id)).toEqual([post.id]);

    const open = await publish(MARTA);
    await configure(MARTA, { hiddenWords: ['zoquete'] });
    const rude = await social().interactions.comment(LAIA, open.id, 'Menudo zoquete');
    await social().moderation.remove('comentario', rude.id);
    await social().moderation.restore('comentario', rude.id);
    expect(await bodies(JORDI, open.id)).toEqual([]);
  });

  test('una cuenta con una medida se ve a sí misma y no repite lo que publica (MED-05)', async () => {
    const post = await publish(MARTA);
    env().identity.frozen.add(LAIA);
    expect((await social().profiles.own(LAIA)).accountId).toBe(LAIA);
    expect((await social().interactions.comment(LAIA, post.id, 'Hola')).body).toBe('Hola');
    expect(await bodies(JORDI, post.id)).toEqual([]);
    env().identity.frozen.delete(LAIA);
    expect(await bodies(JORDI, post.id)).toEqual(['Hola']);
  });

  test('un comentario retirado solo lo ve quien lo escribió', async () => {
    const post = await publish(MARTA);
    const comment = await social().interactions.comment(LAIA, post.id, 'Paga por bizum');
    await social().moderation.remove('comentario', comment.id);
    expect(await bodies(JORDI, post.id)).toEqual([]);
    expect(await bodies(LAIA, post.id)).toEqual(['Paga por bizum']);
  });
});
