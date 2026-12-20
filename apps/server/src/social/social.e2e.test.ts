import { setupIdentity } from '@lumen/identity/testing';
import { createTestSocial } from '@lumen/social/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { signUpUser } from '../testing/e2e';
import { socialIdentityPort } from './bootstrap';

describe('rutas de Social (SOC-01, SOC-02, SOC-03)', () => {
  let app: NestExpressApplication;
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
  };
  afterEach(async () => {
    await app.close();
    await socialEnv.close();
    await identityEnv.close();
  });

  const http = () => request(app.getHttpServer());
  const user = (username: string) => signUpUser(app, identityEnv, username);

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
