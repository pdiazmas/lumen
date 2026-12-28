import type { PostCreate } from '@lumen/contracts';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import sharp from 'sharp';
import { PEOPLE, publishPost, uploadPhoto } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();

const upload = (owner: string) => uploadPhoto(social(), owner);

const publish = (author: string, change: Partial<PostCreate> = {}, photos = 1) =>
  publishPost(social(), author, change, photos);

describe('Fotos sin metadatos (SEC-31)', () => {
  test('se vuelven a codificar sin ubicación ni autor y con 2048 px como máximo', async () => {
    const media = await upload(MARTA);
    expect(media).toMatchObject({ width: 2048, height: 1365 });
    const stored = [...env().blobs.objects.values()][0]!;
    const meta = await sharp(stored).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.exif).toBeUndefined();
    expect(stored.includes(Buffer.from('Marta Soler'))).toBe(false);
  });

  test('rechaza lo que no es una imagen', async () => {
    await expect(
      social().media.upload(MARTA, Readable.from([Buffer.from('<svg onload=alert(1)>')])),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('una foto sin publicar solo la ve quien la subió y se borra al día siguiente', async () => {
    const media = await upload(MARTA);
    await expect(social().media.open(LAIA, media.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(social().media.open(MARTA, media.id)).resolves.toMatchObject({
      contentType: 'image/jpeg',
    });
    later(25 * HOUR);
    // Si el almacén falla, la siguiente pasada aún sabe qué archivo queda (ROB-03).
    const broken = jest.spyOn(env().blobs, 'delete').mockRejectedValueOnce(new Error('almacén'));
    await expect(social().media.purgeOrphans()).rejects.toThrow('Han fallado 1 de 1');
    broken.mockRestore();
    expect(await social().media.purgeOrphans()).toBe(1);
    expect(env().blobs.objects.size).toBe(0);
  });

  test('una subida que se corta a medias no deja nada en el almacén (DOR-02)', async () => {
    const { blobs } = env();
    const put = blobs.put.bind(blobs);
    // Guarda el archivo y se cae antes de contestar.
    const cut = jest.spyOn(blobs, 'put').mockImplementationOnce(async (...args) => {
      await put(...args);
      throw new Error('corte');
    });
    await expect(upload(MARTA)).rejects.toThrow('corte');
    cut.mockRestore();
    expect(blobs.objects.size).toBe(1);
    later(25 * HOUR);
    await social().media.purgeOrphans();
    expect(blobs.objects.size).toBe(0);
  });

  test('una foto grande se enseña en las cuadrículas con una miniatura (REN-08)', async () => {
    const photo = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: '#884422' },
    })
      .png()
      .toBuffer();
    const { id } = await social().media.upload(MARTA, Readable.from([photo]));
    const sizeOf = async (stream: Readable) => {
      const { width, height } = await sharp(await buffer(stream)).metadata();
      return [width, height];
    };
    expect(await sizeOf(await social().media.poster(MARTA, id))).toEqual([640, 480]);
    expect(await sizeOf((await social().media.open(MARTA, id)).stream)).toEqual([1600, 1200]);
  });

  test('la foto de perfil se ve en el perfil y no caduca', async () => {
    const media = await upload(MARTA);
    const profile = await social().profiles.setPhoto(MARTA, media.id);
    expect(profile.photo).toBe(media.id);
    later(25 * HOUR);
    expect(await social().media.purgeOrphans()).toBe(0);
    await expect(social().media.open(LAIA, media.id)).resolves.toMatchObject({
      contentType: 'image/jpeg',
    });
    env().identity.block(MARTA, LAIA);
    await expect(social().media.open(LAIA, media.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('la foto de perfil acompaña a su autora en publicaciones y listas', async () => {
    const face = await upload(MARTA);
    await social().profiles.setPhoto(MARTA, face.id);
    const post = await publish(MARTA);
    expect(post.author.photo).toBe(face.id);
    const [marta, laia] = await social().follows.people(LAIA, [MARTA, LAIA]);
    expect(marta?.photo).toBe(face.id);
    expect(laia?.photo).toBeNull();
  });
});

describe('Publicaciones y carruseles (SOC-04)', () => {
  test('se publica un carrusel y se reordena tras publicar', async () => {
    const post = await publish(MARTA, { caption: 'Atardecer', location: 'Seu Vella' }, 3);
    expect(post).toMatchObject({
      caption: 'Atardecer',
      location: 'Seu Vella',
      own: true,
      likes: 0,
    });
    expect(post.media).toHaveLength(3);
    const reversed = post.media.map((m) => m.id).reverse();
    const edited = await social().posts.update(MARTA, post.id, {
      mediaIds: reversed,
      caption: 'Atardecer desde arriba',
      location: null,
      hideLikes: true,
      music: null,
    });
    expect(edited.media.map((m) => m.id)).toEqual(reversed);
    expect((await social().profiles.own(MARTA)).counts.posts).toBe(1);
  });

  test('no se pueden usar fotos ajenas, ya publicadas ni cambiar las del carrusel', async () => {
    const theirs = await upload(LAIA);
    const base = { caption: '', location: null, hideLikes: false, aiGenerated: false, music: null };
    await expect(
      social().posts.create(MARTA, { ...base, mediaIds: [theirs.id] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const post = await publish(MARTA);
    // Repetir la misma publicación (se perdió la respuesta) devuelve la que ya existe (ROB-61).
    const again = await social().posts.create(MARTA, { ...base, mediaIds: [post.media[0]!.id] });
    expect(again.id).toBe(post.id);
    expect((await social().profiles.own(MARTA)).counts.posts).toBe(1);
    const extra = await upload(MARTA);
    await expect(
      social().posts.create(MARTA, { ...base, mediaIds: [post.media[0]!.id, extra.id] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      social().posts.update(MARTA, post.id, { ...base, mediaIds: [extra.id] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      social().posts.update(LAIA, post.id, { ...base, mediaIds: [post.media[0]!.id] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('borrar la publicación borra sus fotos', async () => {
    const post = await publish(MARTA, {}, 2);
    await social().posts.remove(MARTA, post.id);
    expect(env().blobs.objects.size).toBe(0);
    await expect(social().posts.get(MARTA, post.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('si el almacén falla al borrarla, sus fotos se van en la limpieza del día siguiente', async () => {
    const post = await publish(MARTA, {}, 2);
    const broken = jest.spyOn(env().blobs, 'delete').mockRejectedValue(new Error('almacén'));
    await social().posts.remove(MARTA, post.id);
    broken.mockRestore();
    await expect(social().media.open(LAIA, post.media[0]!.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    later(25 * HOUR);
    expect(await social().media.purgeOrphans()).toBe(2);
    expect(env().blobs.objects.size).toBe(0);
  });

  test('una cuenta privada solo enseña sus publicaciones a quien la sigue', async () => {
    await social().profiles.update(MARTA, {
      displayName: null,
      bio: '',
      link: null,
      private: true,
      showVerified: true,
      aiAccount: false,
    });
    const post = await publish(MARTA);
    await expect(social().posts.get(LAIA, post.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(social().posts.byAuthor(LAIA, MARTA)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(social().media.open(LAIA, post.media[0]!.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await social().follows.follow(LAIA, MARTA);
    await social().follows.accept(MARTA, LAIA);
    expect((await social().posts.byAuthor(LAIA, MARTA)).posts).toHaveLength(1);
  });
});

describe('Interacción (SOC-17)', () => {
  test('me gusta, comentarios y recuento oculto', async () => {
    const post = await publish(MARTA, { hideLikes: true });
    expect(await social().interactions.like(LAIA, post.id)).toEqual({ liked: true, likes: null });
    expect(await social().interactions.like(LAIA, post.id)).toEqual({ liked: true, likes: null });
    expect((await social().posts.get(MARTA, post.id)).likes).toBe(1);
    expect(await social().interactions.unlike(LAIA, post.id)).toEqual({
      liked: false,
      likes: null,
    });

    const comment = await social().interactions.comment(LAIA, post.id, 'Qué luz');
    await social().interactions.likeComment(MARTA, comment.id, true);
    const { comments } = await social().interactions.list(JORDI, post.id);
    expect(comments).toEqual([
      expect.objectContaining({ body: 'Qué luz', likes: 1, liked: false, canDelete: false }),
    ]);
    await expect(social().interactions.deleteComment(JORDI, comment.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await social().interactions.deleteComment(MARTA, comment.id);
    expect((await social().posts.get(MARTA, post.id)).comments).toBe(0);
  });

  test('los comentarios de cuentas bloqueadas no se ven', async () => {
    const post = await publish(MARTA);
    await social().interactions.comment(LAIA, post.id, 'Hola');
    env().identity.block(JORDI, LAIA);
    expect((await social().interactions.list(JORDI, post.id)).comments).toEqual([]);
  });

  test('guardar en «Todo» y en colecciones', async () => {
    const first = await publish(LAIA);
    const second = await publish(JORDI);
    const travel = await social().saves.createCollection(MARTA, 'Viajes');
    await social().saves.save(MARTA, first.id, null);
    await social().saves.save(MARTA, second.id, travel.id);
    const overview = await social().saves.overview(MARTA);
    expect(overview.all).toEqual({ count: 2, cover: second.media[0]!.id });
    expect(overview.collections).toEqual([
      { id: travel.id, name: 'Viajes', count: 1, cover: second.media[0]!.id },
    ]);
    expect((await social().saves.list(MARTA, travel.id)).posts.map((p) => p.id)).toEqual([
      second.id,
    ]);
    expect((await social().posts.get(MARTA, first.id)).saved).toBe(true);
    await expect(social().saves.list(LAIA, travel.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await social().saves.deleteCollection(MARTA, travel.id);
    expect((await social().saves.overview(MARTA)).all.count).toBe(2);
  });
});

describe('Feed (SOC-11)', () => {
  test('«Siguiendo» es cronológico y solo de quien sigues', async () => {
    await social().follows.follow(MARTA, LAIA);
    const old = await publish(LAIA);
    later(HOUR);
    const recent = await publish(MARTA);
    await publish(JORDI);
    const page = await social().feed.feed(MARTA, 'siguiendo');
    expect(page.posts.map((p) => p.id)).toEqual([recent.id, old.id]);
  });

  test('«Para ti» suma recomendaciones públicas y sube lo de quien sigues', async () => {
    await social().follows.follow(MARTA, LAIA);
    const followed = await publish(LAIA);
    const popular = await publish(JORDI);
    await social().profiles.update(AINA, {
      displayName: null,
      bio: '',
      link: null,
      private: true,
      showVerified: true,
      aiAccount: false,
    });
    await publish(AINA);
    const page = await social().feed.feed(MARTA, 'para-ti');
    expect(page.posts.map((p) => p.id)).toEqual([followed.id, popular.id]);
  });

  test('«Amigos» enseña a tus mejores amigos y el bloqueo saca del feed', async () => {
    await social().bestFriends.set(MARTA, [JORDI]);
    const post = await publish(JORDI);
    await publish(LAIA);
    expect((await social().feed.feed(MARTA, 'amigos')).posts.map((p) => p.id)).toEqual([post.id]);
    env().identity.block(JORDI, MARTA);
    expect(
      (await social().feed.feed(MARTA, 'para-ti')).posts.map((p) => p.author.accountId),
    ).toEqual([LAIA]);
  });
});

describe('Hashtags y menciones (SOC-30)', () => {
  test('página de etiqueta con seguir, destacadas y recientes', async () => {
    const quiet = await publish(LAIA, { caption: 'Mercado #FiraDeNadal' });
    later(HOUR);
    const liked = await publish(JORDI, { caption: '#firadenadal en Lleida' });
    later(HOUR);
    const newest = await publish(AINA, { caption: 'Sin etiqueta' });
    await social().interactions.like(MARTA, quiet.id);
    await social().interactions.like(AINA, quiet.id);
    expect(newest.id).toBeDefined();
    expect(await social().feed.hashtag(MARTA, 'firadenadal')).toEqual({
      tag: 'firadenadal',
      posts: 2,
      following: false,
    });
    const recent = await social().feed.hashtagPosts(MARTA, 'firadenadal', 'recientes');
    expect(recent.posts.map((p) => p.id)).toEqual([liked.id, quiet.id]);
    expect((await social().feed.followHashtag(MARTA, 'firadenadal', true)).following).toBe(true);
  });

  test('las menciones avisan a la cuenta mencionada en actividad', async () => {
    const post = await publish(JORDI, { caption: 'Con @martasoler en la Seu' });
    await social().interactions.comment(LAIA, post.id, '¡Qué bien, @martasoler!');
    await social().interactions.like(LAIA, post.id);
    await social().interactions.like(AINA, post.id);
    await social().follows.follow(LAIA, JORDI);
    const marta = await social().activity.get(MARTA);
    expect(marta.items.map((i) => i.kind).sort()).toEqual(['mention', 'mention']);
    // Mencionar a quien publicó dentro de un comentario no le repite el aviso.
    await social().interactions.comment(AINA, post.id, 'Gran foto, @jordimas');
    const jordi = await social().activity.get(JORDI);
    expect(jordi.items.filter((i) => i.kind === 'mention')).toEqual([]);
    expect(jordi.items.filter((i) => i.kind === 'comment')).toHaveLength(2);
    expect(jordi.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'like',
          others: 0,
          actors: [expect.anything(), expect.anything()],
        }),
        expect.objectContaining({ kind: 'comment', text: '¡Qué bien, @martasoler!' }),
        expect.objectContaining({ kind: 'follow' }),
      ]),
    );
  });
});

describe('Borrado de cuenta (NUC-24)', () => {
  test('se borran publicaciones, fotos, me gusta y guardados', async () => {
    const post = await publish(MARTA);
    const theirs = await publish(LAIA);
    await social().interactions.like(MARTA, theirs.id);
    await social().saves.save(MARTA, theirs.id, null);
    // Una baja a medias se puede repetir: ningún archivo se queda sin quien lo nombre.
    const broken = jest.spyOn(env().blobs, 'delete').mockRejectedValueOnce(new Error('almacén'));
    await expect(social().purgeAccount(MARTA)).rejects.toThrow('Han fallado 1');
    broken.mockRestore();
    await social().purgeAccount(MARTA);
    await expect(social().posts.get(LAIA, post.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await social().posts.get(LAIA, theirs.id)).likes).toBe(0);
    expect(env().blobs.objects.size).toBe(2);
  });
});

describe('Centro de avisos e Inicio (TRV-02, TRV-04)', () => {
  const viewer = (accountId: string) => ({ accountId, sessionId: 'sesion' });

  test('la actividad llega como avisos, sin el texto de los comentarios', async () => {
    const post = await publish(JORDI);
    await social().interactions.comment(LAIA, post.id, 'Comentario privado');
    await social().interactions.like(LAIA, post.id);
    const notices = await social().center.notices!(viewer(JORDI));
    expect(notices.map((n) => [n.kind, n.ref])).toEqual(
      expect.arrayContaining([
        ['social.like', post.id],
        ['social.comment', post.id],
      ]),
    );
    expect(JSON.stringify(notices)).not.toContain('Comentario privado');
  });

  test('una cuenta privada que aún no ha aceptado no cuenta en Inicio que ha publicado', async () => {
    await social().profiles.update(JORDI, {
      displayName: null,
      bio: '',
      link: null,
      private: true,
      showVerified: true,
      aiAccount: false,
    });
    await social().follows.follow(MARTA, JORDI);
    await publish(JORDI);
    expect(await social().center.homeItems!(viewer(MARTA))).toEqual([]);
  });

  test('en Inicio, quién de la gente que sigues ha publicado en el último día', async () => {
    await social().follows.follow(MARTA, JORDI);
    await social().follows.follow(MARTA, LAIA);
    expect(await social().center.homeItems!(viewer(MARTA))).toEqual([]);
    await publish(JORDI);
    later(HOUR);
    await publish(LAIA);
    await publish(AINA);
    const [item] = await social().center.homeItems!(viewer(MARTA));
    expect(item).toMatchObject({ kind: 'social.posts', count: 2 });
    expect(item!.actors.map((a) => a.username)).toEqual(['laiagiro', 'jordimas']);
    later(25 * HOUR);
    expect(await social().center.homeItems!(viewer(MARTA))).toEqual([]);
  });
});
