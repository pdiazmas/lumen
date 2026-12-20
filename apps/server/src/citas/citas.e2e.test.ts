import { createTestCitas } from '@lumen/citas/testing';
import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { PIXEL, signUpUser, verifyIdentity } from '../testing/e2e';
import { citasIdentityPort } from './bootstrap';

describe('rutas de Citas (CIT-01, CIT-02, CIT-03, CIT-34)', () => {
  let app: NestExpressApplication;
  let identityEnv: Awaited<ReturnType<typeof setupIdentity>>;
  let citasEnv: Awaited<ReturnType<typeof createTestCitas>>;

  const start = async (pillars = '') => {
    identityEnv = await setupIdentity();
    citasEnv = await createTestCitas(citasIdentityPort(identityEnv.identity));
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_PER_MINUTE: '1000',
      LUMEN_PILLARS: pillars,
    });
    app = await createApp({ config, identity: identityEnv.identity, citas: citasEnv.citas });
  };
  afterEach(async () => {
    await app.close();
    await citasEnv.close();
    await identityEnv.close();
  });

  const http = () => request(app.getHttpServer());
  const user = (username: string) => signUpUser(app, identityEnv, username);
  const upload = (auth: Record<string, string>, path = 'photo', body = PIXEL) =>
    http()
      .put(`/v1/citas/media/${path}`)
      .set(auth)
      .set('Content-Type', 'application/octet-stream')
      .send(body);
  const profileOf = async (auth: Record<string, string>) => {
    const photoIds = [];
    for (let i = 0; i < 3; i++) photoIds.push((await upload(auth).expect(200)).body.id as string);
    return {
      birthDate: '1999-05-14',
      gender: 'mujer',
      intention: 'pareja',
      job: 'Enfermera',
      city: 'Lleida',
      photoIds,
      answers: [{ prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta' }],
    };
  };

  test('alta con identidad verificada, perfil ajeno, preferencias y borrado', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');

    const before = await http().get('/v1/citas/status').set(marta.auth).expect(200);
    expect(before.body).toMatchObject({ verified: false, profile: null });
    await http()
      .put('/v1/citas/profile')
      .set(marta.auth)
      .send(await profileOf(marta.auth))
      .expect(403);

    await verifyIdentity(app, marta.auth);
    await verifyIdentity(app, laia.auth);
    const created = await http()
      .put('/v1/citas/profile')
      .set(marta.auth)
      .send(await profileOf(marta.auth))
      .expect(200);
    expect(created.body).toMatchObject({ accountId: marta.accountId, verified: true, own: true });
    await http()
      .put('/v1/citas/profile')
      .set(laia.auth)
      .send(await profileOf(laia.auth))
      .expect(200);

    const seen = await http()
      .get(`/v1/citas/profiles/${marta.accountId}`)
      .set(laia.auth)
      .expect(200);
    expect(seen.body).toMatchObject({ own: false, birthDate: null, job: 'Enfermera' });
    const photo = await http()
      .get(`/v1/citas/media/${seen.body.photos[0]}`)
      .set(laia.auth)
      .expect(200);
    expect(photo.headers['content-type']).toBe('image/jpeg');

    const preferences = {
      interestedIn: ['mujer'],
      ageMin: 25,
      ageMax: 34,
      maxDistanceKm: 30,
      expandRange: false,
    };
    await http()
      .put('/v1/citas/preferences')
      .set(marta.auth)
      .send({ ...preferences, ageMin: 40 })
      .expect(400);
    await http().put('/v1/citas/preferences').set(marta.auth).send(preferences).expect(200);
    const after = await http().get('/v1/citas/status').set(marta.auth).expect(200);
    expect(after.body.preferences).toEqual(preferences);

    await upload(marta.auth, 'voice', Buffer.from('no soy un audio')).expect(400);
    await http().delete('/v1/citas/profile').set(marta.auth).expect(204);
    await http().get(`/v1/citas/profiles/${marta.accountId}`).set(laia.auth).expect(404);
  });

  test('con el pilar apagado las rutas no existen', async () => {
    await start('social');
    const marta = await user('martasoler');
    await http().get('/v1/citas/status').set(marta.auth).expect(404);
  });
});
