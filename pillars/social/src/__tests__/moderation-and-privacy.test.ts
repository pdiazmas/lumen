// Retirar y devolver contenido, menciones, comentarios ocultos, bloqueos y cuentas privadas: lo que
// halló la auditoría de Social del 24-12-2026.
import { PEOPLE, publishPost, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';
const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();
const base = {
  displayName: null,
  bio: '',
  link: null,
  showVerified: true,
  aiAccount: false,
};
const priv = (a: string, p = true) => social().profiles.update(a, { ...base, private: p });
const bodies = async (v: string, p: string) =>
  (await social().interactions.list(v, p)).comments.map((c) => c.body);

test('devolver una publicación que su autora tenía archivada no la publica', async () => {
  const post = await publishPost(social(), MARTA);
  await social().posts.setArchived(MARTA, post.id, true);
  await social().moderation.remove('publicacion', post.id);
  await social().moderation.restore('publicacion', post.id);
  await expect(social().posts.get(LAIA, post.id)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});
test('comentario retirado: la autora de la publicación no lo ve', async () => {
  const post = await publishPost(social(), MARTA);
  const c = await social().interactions.comment(LAIA, post.id, 'Paga por bizum');
  await social().moderation.remove('comentario', c.id);
  expect(await bodies(MARTA, post.id)).toEqual([]);
});
test('devolver un comentario que estaba oculto lo deja oculto', async () => {
  const post = await publishPost(social(), MARTA);
  await social().safety.restrict(MARTA, LAIA, true);
  const c = await social().interactions.comment(LAIA, post.id, 'Hola');
  await social().moderation.remove('comentario', c.id);
  await social().moderation.restore('comentario', c.id);
  expect(await bodies(JORDI, post.id)).toEqual([]);
});
test('mención en publicación archivada no enseña el texto', async () => {
  const post = await publishPost(social(), JORDI, {
    caption: 'Secreto con @martasoler',
  });
  await social().posts.setArchived(JORDI, post.id, true);
  expect((await social().activity.get(MARTA)).items).toEqual([]);
});
test('mención en publicación retirada', async () => {
  const post = await publishPost(social(), JORDI, {
    caption: 'Insulto a @martasoler',
  });
  await social().moderation.remove('publicacion', post.id);
  expect((await social().activity.get(MARTA)).items).toEqual([]);
});
test('mención en comentario retirado', async () => {
  const post = await publishPost(social(), JORDI);
  const c = await social().interactions.comment(LAIA, post.id, 'Insulto a @martasoler');
  await social().moderation.remove('comentario', c.id);
  expect((await social().activity.get(MARTA)).items).toEqual([]);
});
test('mención de cuenta privada que no sigo', async () => {
  await priv(JORDI);
  await publishPost(social(), JORDI, {
    caption: 'Privado: @martasoler se va a Oslo',
  });
  expect((await social().activity.get(MARTA)).items).toEqual([]);
});
test('mención en comentario de una publicación de quien me bloquea', async () => {
  const post = await publishPost(social(), JORDI);
  env().identity.block(JORDI, MARTA);
  await social().interactions.comment(LAIA, post.id, 'mira @martasoler');
  expect((await social().activity.get(MARTA)).items).toEqual([]);
});
test('historia para mejores amigos que menciona a quien no esta', async () => {
  await social().stories.create(LAIA, {
    mediaId: (await uploadPhoto(social(), LAIA)).id,
    audience: 'mejores-amigos',
    stickers: [{ kind: 'mencion', username: 'martasoler' }],
  });
  const items = (await social().activity.get(MARTA)).items;
  expect(items).toEqual([]);
});
test('el recuento de comentarios no cuenta los ocultos', async () => {
  const post = await publishPost(social(), MARTA);
  await social().safety.restrict(MARTA, LAIA, true);
  await social().interactions.comment(LAIA, post.id, 'Hola');
  expect(await bodies(JORDI, post.id)).toEqual([]);
  expect((await social().posts.get(JORDI, post.id)).comments).toBe(0);
});
test('coautora bloqueada no sale en la ficha', async () => {
  const post = await publishPost(social(), MARTA);
  await social().collaborations.set(MARTA, post.id, [LAIA]);
  await social().collaborations.answer(LAIA, post.id, true);
  env().identity.block(LAIA, JORDI);
  expect((await social().posts.get(JORDI, post.id)).collaborators).toEqual([]);
});
test('borrar mi comentario aunque la cuenta se haya hecho privada', async () => {
  const post = await publishPost(social(), MARTA);
  const c = await social().interactions.comment(LAIA, post.id, 'Hola');
  await priv(MARTA);
  await social().interactions.deleteComment(LAIA, c.id);
});
test('quitar mi me gusta aunque la cuenta se haya hecho privada', async () => {
  const post = await publishPost(social(), MARTA);
  await social().interactions.like(LAIA, post.id);
  await priv(MARTA);
  await social().interactions.unlike(LAIA, post.id);
});
test('guardados: recuento y portada solo de lo visible', async () => {
  const post = await publishPost(social(), LAIA);
  await social().saves.save(MARTA, post.id, null);
  await social().posts.setArchived(LAIA, post.id, true);
  expect((await social().saves.list(MARTA)).posts).toEqual([]);
  expect((await social().saves.overview(MARTA)).all).toEqual({
    count: 0,
    cover: null,
  });
});
test('invitadas con bloqueo entre si', async () => {
  await social().follows.follow(LAIA, MARTA);
  await social().follows.follow(JORDI, MARTA);
  env().identity.block(LAIA, JORDI);
  const e = await social().events.create(MARTA, {
    title: 'x',
    place: 'y',
    startsAt: new Date(env().clock.now().getTime() + 48 * HOUR).toISOString(),
    description: '',
    guests: [LAIA, JORDI],
    pot: false,
  });
  expect((await social().events.get(JORDI, e.id)).guests.map((g) => g.profile.username)).toEqual([
    'jordimas',
  ]);
});
test('editar no repite el aviso de la mencion', async () => {
  const post = await publishPost(social(), JORDI, {
    caption: 'Con @martasoler',
  });
  const at = (await social().activity.get(MARTA)).items[0]!.at;
  later(HOUR);
  await social().posts.update(JORDI, post.id, {
    mediaIds: post.media.map((m) => m.id),
    caption: 'Con @martasoler',
    location: 'Lleida',
    hideLikes: false,
    music: null,
  });
  expect((await social().activity.get(MARTA)).items[0]!.at).toBe(at);
});
test('quien organiza ve lo aportado por quien se da de baja', async () => {
  await social().follows.follow(LAIA, MARTA);
  const e = await social().events.create(MARTA, {
    title: 'x',
    place: 'y',
    startsAt: new Date(env().clock.now().getTime() + 48 * HOUR).toISOString(),
    description: '',
    guests: [LAIA],
    pot: true,
  });
  await social().events.recordContribution(LAIA, e.id, {
    id: '01900000-0000-7000-8000-0000000000a1',
    amountCents: 1500,
  });
  await social().onBlocked(MARTA, LAIA);
  const after = await social().events.get(MARTA, e.id);
  expect([after.guests.length, after.pot]).toEqual([0, { totalCents: 1500, mineCents: 0 }]);
});
test('denunciar comentario oculto que no veo', async () => {
  const post = await publishPost(social(), MARTA);
  await social().safety.restrict(MARTA, LAIA, true);
  const c = await social().interactions.comment(LAIA, post.id, 'Hola');
  await expect(social().interactions.likeComment(JORDI, c.id, true)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});
test('borrar la cuenta de quien fue mejor amiga / vista no deja rastro en el export', async () => {
  const data = await social().exportAccount(AINA);
  expect(Object.values(data).every((v) => (v as unknown[]).length === 0)).toBe(true);
});
