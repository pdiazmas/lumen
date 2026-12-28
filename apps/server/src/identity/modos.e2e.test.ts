import { PIXEL } from '../testing/e2e';
import { citasAppHarness } from '../testing/citas-app';

type Auth = Record<string, string>;

describe('los modos se cumplen en el servidor (NUC-09, NUC-10)', () => {
  const { start, http, user, verify } = citasAppHarness();
  const setMode = (auth: Auth, mode: string, change: object) =>
    http().put(`/v1/modes/${mode}`).set(auth).send(change);
  const modeOf = async (auth: Auth, mode: string) =>
    (await http().get('/v1/modes').set(auth).expect(200)).body.modes.find(
      (m: { mode: string }) => m.mode === mode,
    );
  const upload = async (auth: Auth, path: string) =>
    (
      await http()
        .put(path)
        .set(auth)
        .set('Content-Type', 'application/octet-stream')
        .send(PIXEL)
        .expect(200)
    ).body.id as string;

  test('en Trabajo no hay seguidores: quien los elija desde una app antigua deja escribir a todos', async () => {
    await start('', { social: true });
    const marta = await user('martasoler');
    expect(await modeOf(marta.auth, 'social')).toMatchObject({ messages: 'everyone' });
    await setMode(marta.auth, 'work', { messages: 'followers' }).expect(200);
    expect(await modeOf(marta.auth, 'work')).toMatchObject({ messages: 'everyone' });
  });

  test('Social: «Privado» es la cuenta privada, y apagado nadie la ve ni se publica', async () => {
    await start('', { social: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const publish = async () =>
      http()
        .post('/v1/social/posts')
        .set(marta.auth)
        .send({
          mediaIds: [await upload(marta.auth, '/v1/social/media')],
          caption: 'Hola',
          location: null,
          hideLikes: false,
          aiGenerated: false,
          music: null,
        });
    const seenByLaia = () => http().get('/v1/social/profiles/martasoler').set(laia.auth);
    const post = await publish();
    expect(post.status).toBe(201);

    await setMode(marta.auth, 'social', { visibility: 'private' }).expect(200);
    expect((await seenByLaia().expect(200)).body).toMatchObject({ private: true, locked: true });
    await http().get(`/v1/social/posts/${post.body.id}`).set(laia.auth).expect(404);

    await setMode(marta.auth, 'social', { visibility: 'public', enabled: false }).expect(200);
    await seenByLaia().expect(404);
    await http().get(`/v1/social/posts/${post.body.id}`).set(laia.auth).expect(404);
    // Quien lo ha apagado sigue viendo lo suyo, y se le dice por qué no puede publicar.
    await http().get('/v1/social/profiles/martasoler').set(marta.auth).expect(200);
    const refused = await publish();
    expect(refused.body.error.code).toBe('MODE_DISABLED');
    const like = await http().post(`/v1/social/posts/${post.body.id}/like`).set(marta.auth);
    expect(like.body.error.code).toBe('MODE_DISABLED');
    // Un cambio con un valor que no vale no se queda a medias.
    await setMode(marta.auth, 'social', { visibility: 'private', messages: 'matches' }).expect(400);
    expect(await modeOf(marta.auth, 'social')).toMatchObject({ visibility: 'public' });

    await setMode(marta.auth, 'social', { enabled: true }).expect(200);
    await http().get(`/v1/social/posts/${post.body.id}`).set(laia.auth).expect(200);
  });

  test('Citas: apagarlo es pausar el perfil, y dejar de compartir la ubicación la borra', async () => {
    await start();
    const { auth } = await user('laiagiro');
    // Sin perfil no hay nada que pausar: la elección del alta no lo esconde cuando se cree.
    await setMode(auth, 'dating', { enabled: false }).expect(200);
    await verify(auth);
    const photoIds = [];
    for (let i = 0; i < 3; i++) photoIds.push(await upload(auth, '/v1/citas/media/photo'));
    await http()
      .put('/v1/citas/profile')
      .set(auth)
      .send({
        birthDate: '1999-05-14',
        gender: 'mujer',
        intention: 'pareja',
        job: '',
        city: '',
        photoIds,
        answers: [{ prompt: 'domingo', kind: 'texto', text: 'Siesta' }],
        sensitiveConsent: true,
      })
      .expect(200);
    await http().put('/v1/citas/location').set(auth).send({ lat: 41.61, lon: 0.62 }).expect(204);
    expect(await modeOf(auth, 'dating')).toMatchObject({ enabled: true, location: 'approximate' });

    await setMode(auth, 'dating', { enabled: false, location: 'nobody' }).expect(200);
    expect(await modeOf(auth, 'dating')).toMatchObject({ enabled: false, location: 'nobody' });
    const { body } = await http().get('/v1/citas/status').set(auth).expect(200);
    expect(body.visibility.paused).toBe(true);
    const copy = await http()
      .post('/v1/privacy/export')
      .set(auth)
      .send({ sections: ['dating'] })
      .expect(200);
    expect(copy.body.sections.dating.settings).toMatchObject([
      { paused: true, lat: null, lon: null },
    ]);
    // La ubicación se comparte desde Citas, que la pide al móvil.
    await setMode(auth, 'dating', { location: 'approximate' }).expect(400);
  });
});
