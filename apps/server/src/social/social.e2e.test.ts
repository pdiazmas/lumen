import { APP_CONTRACT, APP_CONTRACT_HEADER } from '@lumen/contracts';
import { setupIdentity } from '@lumen/identity/testing';
import { createTestSocial, syntheticVideo } from '@lumen/social/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { PIXEL, signUpUser } from '../testing/e2e';
import { watchContract } from '../testing/contract';
import { socialIdentityPort } from './bootstrap';

describe('rutas de Social (SOC-01 a SOC-17, SOC-24, SOC-30, SOC-33, SOC-36)', () => {
  let app: NestExpressApplication;
  let mismatches: ReadonlySet<string>;
  let identityEnv: Awaited<ReturnType<typeof setupIdentity>>;
  let socialEnv: Awaited<ReturnType<typeof createTestSocial>>;

  const start = async (pillars = '') => {
    identityEnv = await setupIdentity();
    socialEnv = await createTestSocial(socialIdentityPort(identityEnv.identity));
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_PER_MINUTE: '1000',
      LUMEN_PILLARS: pillars,
    });
    app = await createApp({ config, identity: identityEnv.identity, social: socialEnv.social });
    mismatches = watchContract(app);
  };
  afterEach(async () => {
    await app.close();
    await socialEnv.close();
    await identityEnv.close();
    expect([...mismatches]).toEqual([]);
  });

  const http = () =>
    request.agent(app.getHttpServer()).set(APP_CONTRACT_HEADER, String(APP_CONTRACT));
  const user = (username: string) => signUpUser(app, identityEnv, username);
  const upload = (auth: Record<string, string>) =>
    http()
      .put('/v1/social/media')
      .set(auth)
      .set('Content-Type', 'application/octet-stream')
      .send(PIXEL)
      .expect(200);

  test('perfil, cuenta privada, solicitud y mejores amigos', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');

    const edited = await http()
      .put('/v1/social/profile')
      .set(laia.auth)
      .send({
        displayName: 'Laia Giró',
        bio: 'Lleida',
        link: null,
        private: true,
        showVerified: true,
        aiAccount: false,
      })
      .expect(200);
    expect(edited.body).toMatchObject({ displayName: 'Laia Giró', private: true, own: true });

    const follow = await http()
      .post(`/v1/social/follows/${laia.accountId}`)
      .set(marta.auth)
      .expect(201);
    expect(follow.body).toEqual({ following: 'requested' });
    const locked = await http().get('/v1/social/profiles/laiagiro').set(marta.auth).expect(200);
    expect(locked.body).toMatchObject({ locked: true, bio: 'Lleida' });
    await http().get(`/v1/social/profiles/${laia.accountId}/followers`).set(marta.auth).expect(403);

    const requests = await http().get('/v1/social/follow-requests').set(laia.auth).expect(200);
    expect(requests.body.people.map((p: { username: string }) => p.username)).toEqual([
      'martasoler',
    ]);
    await http().post(`/v1/social/follow-requests/${marta.accountId}`).set(laia.auth).expect(204);
    const followers = await http()
      .get(`/v1/social/profiles/${laia.accountId}/followers`)
      .set(marta.auth)
      .expect(200);
    expect(followers.body).toMatchObject({ people: [{ username: 'martasoler' }], next: null });

    const friends = await http()
      .put('/v1/social/best-friends')
      .set(marta.auth)
      .send({ accountIds: [laia.accountId] })
      .expect(200);
    expect(friends.body.friends.map((p: { username: string }) => p.username)).toEqual(['laiagiro']);
  });

  test('bloquear rompe el seguimiento y oculta el perfil', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    await http().post(`/v1/social/follows/${laia.accountId}`).set(marta.auth).expect(201);
    await http().post('/v1/blocks').set(laia.auth).send({ accountId: marta.accountId }).expect(204);
    await http().delete(`/v1/blocks/${marta.accountId}`).set(laia.auth).expect(204);
    const profile = await http().get('/v1/social/profiles/laiagiro').set(marta.auth).expect(200);
    expect(profile.body.relation.following).toBe('none');
  });

  test('foto, publicación, feed, me gusta, comentario, guardado y etiqueta', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const media = await upload(marta.auth);
    expect(media.body).toMatchObject({ width: 1, height: 1 });
    const post = await http()
      .post('/v1/social/posts')
      .set(marta.auth)
      .send({
        mediaIds: [media.body.id],
        caption: 'Con @laiagiro en la #FiraDeNadal',
        location: 'Seu Vella',
        hideLikes: false,
        aiGenerated: false,
        music: null,
      })
      .expect(201);
    const photo = await http().get(`/v1/social/media/${media.body.id}`).set(laia.auth).expect(200);
    expect(photo.headers['content-type']).toBe('image/jpeg');

    const feed = await http().get('/v1/social/feed?mode=para-ti').set(laia.auth).expect(200);
    expect(feed.body.posts.map((p: { id: string }) => p.id)).toEqual([post.body.id]);

    // Lo mirado se apunta sin respuesta, con datos estrictos, y se puede reiniciar (SOC-11).
    const views = { views: [{ postId: post.body.id, dwellMs: 9000, completed: true }] };
    await http().post('/v1/social/views').set(laia.auth).send(views).expect(204);
    await http()
      .post('/v1/social/views')
      .set(laia.auth)
      .send({ views: [{ ...views.views[0], dwellMs: -1 }] })
      .expect(400);
    await http().post('/v1/social/views').send(views).expect(401);
    await http().delete('/v1/social/views').set(laia.auth).expect(204);
    const liked = await http()
      .post(`/v1/social/posts/${post.body.id}/like`)
      .set(laia.auth)
      .expect(201);
    expect(liked.body).toEqual({ liked: true, likes: 1 });
    await http()
      .post(`/v1/social/posts/${post.body.id}/comments`)
      .set(laia.auth)
      .send({ body: '¡Qué luz!' })
      .expect(201);
    await http()
      .put(`/v1/social/posts/${post.body.id}/save`)
      .set(laia.auth)
      .send({ collectionId: null })
      .expect(204);
    const saved = await http().get('/v1/social/saved').set(laia.auth).expect(200);
    expect(saved.body.all.count).toBe(1);
    const tag = await http().get('/v1/social/hashtags/FiraDeNadal').set(laia.auth).expect(200);
    expect(tag.body).toEqual({ tag: 'firadenadal', posts: 1, following: false });

    const activity = await http().get('/v1/social/activity').set(marta.auth).expect(200);
    expect(activity.body.items.map((i: { kind: string }) => i.kind).sort()).toEqual([
      'comment',
      'like',
    ]);
    const mentioned = await http().get('/v1/social/activity').set(laia.auth).expect(200);
    expect(mentioned.body.items).toEqual([expect.objectContaining({ kind: 'mention' })]);

    // La copia de datos lleva lo de Social: lo publicado y lo que se ha hecho con lo de otros.
    const copy = await http()
      .post('/v1/privacy/export')
      .set(laia.auth)
      .send({ sections: ['posts'] })
      .expect(200);
    expect(copy.body.sections.posts.comments).toEqual([
      expect.objectContaining({ body: '¡Qué luz!' }),
    ]);
    expect(copy.body.sections.posts.likes).toHaveLength(1);
    expect(copy.body.sections.posts.saves).toHaveLength(1);
  });

  test('historia con encuesta, vistas, respuestas y destacada', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const media = await upload(laia.auth);
    const story = await http()
      .post('/v1/social/stories')
      .set(laia.auth)
      .send({
        mediaId: media.body.id,
        audience: 'todos',
        stickers: [
          { kind: 'encuesta', question: '¿Sushi o pizza?', options: ['Sushi', 'Pizza'] },
          { kind: 'pregunta', prompt: '¿Plan para el finde?' },
        ],
      })
      .expect(201);
    await http().post(`/v1/social/follows/${laia.accountId}`).set(marta.auth).expect(201);
    const tray = await http().get('/v1/social/stories/tray').set(marta.auth).expect(200);
    expect(tray.body.rings).toEqual([expect.objectContaining({ seen: false })]);
    const id = story.body.id;
    await http().post(`/v1/social/stories/${id}/view`).set(marta.auth).expect(204);
    const voted = await http()
      .post(`/v1/social/stories/${id}/poll`)
      .set(marta.auth)
      .send({ option: 0 })
      .expect(201);
    expect(voted.body.poll).toEqual({ votes: [1, 0], voted: 0 });
    await http()
      .post(`/v1/social/stories/${id}/answers`)
      .set(marta.auth)
      .send({ text: 'Montaña' })
      .expect(204);
    await http().get(`/v1/social/stories/${id}/insights`).set(marta.auth).expect(404);
    const insights = await http().get(`/v1/social/stories/${id}/insights`).set(laia.auth);
    expect(insights.body.answers).toEqual([expect.objectContaining({ text: 'Montaña' })]);

    const highlight = await http()
      .post('/v1/social/highlights')
      .set(laia.auth)
      .send({ title: 'Viajes', storyIds: [id] })
      .expect(201);
    const list = await http()
      .get(`/v1/social/profiles/${laia.accountId}/highlights`)
      .set(marta.auth)
      .expect(200);
    expect(list.body.highlights).toEqual([
      { id: highlight.body.id, title: 'Viajes', cover: media.body.id, count: 1 },
    ]);
    await http()
      .post('/v1/social/stories')
      .set(laia.auth)
      .send({ mediaId: media.body.id, audience: 'todos', stickers: [], extra: 1 })
      .expect(400);
  });

  test('vídeo recortado, reel y descarga por trozos', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const video = await http()
      .put('/v1/social/media/video?filtro=calido&inicio=0&fin=2')
      .set(marta.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(await syntheticVideo(3))
      .expect(200);
    expect(video.body).toMatchObject({ kind: 'video', width: 1080 });
    await http()
      .put(`/v1/social/media/${video.body.id}/details`)
      .set(marta.auth)
      .send({ subtitles: [{ startMs: 0, endMs: 900, text: 'Hola' }], overlay: null })
      .expect(200);
    const reel = await http()
      .post('/v1/social/posts')
      .set(marta.auth)
      .send({
        mediaIds: [video.body.id],
        caption: '#cuina',
        location: null,
        hideLikes: false,
        aiGenerated: false,
        music: { title: 'Sonido original', artist: 'Marta Soler' },
      })
      .expect(201);
    expect(reel.body.reel).toBe(true);
    const reels = await http().get('/v1/social/reels').set(laia.auth).expect(200);
    expect(reels.body.posts.map((p: { id: string }) => p.id)).toEqual([reel.body.id]);
    const part = await http()
      .get(`/v1/social/media/${video.body.id}`)
      .set(laia.auth)
      .set('Range', 'bytes=0-99')
      .expect(206);
    expect(part.headers['content-type']).toBe('video/mp4');
    expect(part.headers['content-range']).toMatch(/^bytes 0-99\/\d+$/);
    await http().get(`/v1/social/media/${video.body.id}/poster`).set(laia.auth).expect(200);
    await http()
      .put('/v1/social/media/video?inicio=3&fin=1')
      .set(marta.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('x'))
      .expect(400);
  });

  test('explorar, repost, coautoría, archivo, controles de seguridad y denuncia', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const jordi = await user('jordimas');
    const media = await upload(laia.auth);
    const post = await http()
      .post('/v1/social/posts')
      .set(laia.auth)
      .send({
        mediaIds: [media.body.id],
        caption: 'Brunch #receta',
        location: 'Gràcia',
        hideLikes: false,
        aiGenerated: false,
        music: null,
      })
      .expect(201);
    const id = post.body.id as string;
    const explore = await http()
      .get('/v1/social/explore?interest=comida')
      .set(marta.auth)
      .expect(200);
    expect(explore.body.posts.map((p: { id: string }) => p.id)).toEqual([id]);
    const found = await http().get('/v1/social/explore/search?q=gr').set(marta.auth).expect(200);
    expect(found.body.places).toEqual([{ name: 'Gràcia', posts: 1 }]);
    await http().get('/v1/social/places?name=Gr%C3%A0cia').set(marta.auth).expect(200);

    await http()
      .put(`/v1/social/posts/${id}/repost`)
      .set(marta.auth)
      .send({ note: 'Top' })
      .expect(204);
    const reposts = await http()
      .get(`/v1/social/profiles/${marta.accountId}/reposts`)
      .set(jordi.auth)
      .expect(200);
    expect(reposts.body.reposts[0]).toMatchObject({ note: 'Top', post: { id } });
    await http().get(`/v1/social/profiles/${laia.accountId}/tagged`).set(marta.auth).expect(200);

    const invited = await http()
      .put(`/v1/social/posts/${id}/collaborators`)
      .set(laia.auth)
      .send({ accountIds: [jordi.accountId] })
      .expect(200);
    expect(invited.body.collaborators).toEqual([]);
    await http()
      .put(`/v1/social/posts/${id}/collaborators`)
      .set(marta.auth)
      .send({ accountIds: [jordi.accountId] })
      .expect(404);
    await http()
      .put(`/v1/social/posts/${id}/collaboration`)
      .set(jordi.auth)
      .send({ accept: true })
      .expect(204);

    const safety = await http().get('/v1/social/safety').set(laia.auth).expect(200);
    await http()
      .put('/v1/social/safety')
      .set(laia.auth)
      .send({ ...safety.body.settings, comments: 'nadie' })
      .expect(200);
    await http()
      .post(`/v1/social/posts/${id}/comments`)
      .set(marta.auth)
      .send({ body: 'Hola' })
      .expect(403);
    await http().put('/v1/social/safety/limit').set(laia.auth).send({ days: 3 }).expect(400);
    await http()
      .post('/v1/social/restricted')
      .set(laia.auth)
      .send({ accountId: marta.accountId })
      .expect(204);
    const restricted = await http().get('/v1/social/restricted').set(laia.auth).expect(200);
    expect(restricted.body.accounts).toHaveLength(1);
    await http()
      .post('/v1/social/reports')
      .set(marta.auth)
      .send({ kind: 'publicacion', targetId: id, reason: 'spam' })
      .expect(201);

    await http()
      .put(`/v1/social/posts/${id}/archive`)
      .set(laia.auth)
      .send({ archived: true })
      .expect(200);
    await http().get(`/v1/social/posts/${id}`).set(marta.auth).expect(404);
    const archive = await http().get('/v1/social/archive/posts').set(laia.auth).expect(200);
    expect(archive.body.posts.map((p: { id: string }) => p.id)).toEqual([id]);
  });

  test('las fotos rechazan lo que no es imagen y los textos tienen límite', async () => {
    await start();
    const marta = await user('martasoler');
    await http()
      .put('/v1/social/media')
      .set(marta.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('<svg onload="alert(1)"/>'))
      .expect(400);
    await http()
      .post('/v1/social/posts')
      .set(marta.auth)
      .send({
        mediaIds: ['0190a000-0000-7000-8000-000000000001'],
        caption: 'x'.repeat(2201),
        location: null,
        hideLikes: false,
        aiGenerated: false,
        music: null,
      })
      .expect(400);
    await http().get('/v1/social/feed?mode=todo').set(marta.auth).expect(400);
  });

  test('valida la entrada y exige sesión', async () => {
    await start();
    const marta = await user('martasoler');
    await http().get('/v1/social/profile').expect(401);
    await http()
      .put('/v1/social/profile')
      .set(marta.auth)
      .send({
        displayName: null,
        bio: 'x'.repeat(151),
        link: null,
        private: false,
        showVerified: true,
        aiAccount: false,
      })
      .expect(400);
    await http()
      .put('/v1/social/profile')
      .set(marta.auth)
      .send({
        displayName: null,
        bio: '',
        link: 'javascript:alert(1)',
        private: false,
        showVerified: true,
        aiAccount: false,
      })
      .expect(400);
    await http().post('/v1/social/follows/no-es-un-id').set(marta.auth).expect(400);
    await http().get('/v1/social/profiles/nadie').set(marta.auth).expect(404);
  });

  test('con Social apagado sus rutas no existen', async () => {
    await start('citas');
    const marta = await user('martasoler');
    await http().get('/v1/social/profile').set(marta.auth).expect(404);
  });
});
