import type { Citas } from '@lumen/citas';
import { profileIdOf } from '@lumen/citas/testing';
import { FlagService } from '@lumen/flags';
import { APP_CONTRACT_HEADER } from '@lumen/contracts';
import { citasAppHarness } from '../testing/citas-app';
import { PIXEL } from '../testing/e2e';
import { CITAS } from './tokens';

describe('rutas de Citas (CIT-01, CIT-02, CIT-03, CIT-05, CIT-06, CIT-07, CIT-10, CIT-24, CIT-34, CIT-38)', () => {
  const { start, http, user, verify, service } = citasAppHarness();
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
      sensitiveConsent: true,
    };
  };

  test('alta con identidad verificada, perfil ajeno, preferencias y borrado', async () => {
    await start();
    const marta = await user('martasoler');
    const laia = await user('laiagiro');

    const before = await http().get('/v1/citas/status').set(marta.auth).expect(200);
    expect(before.body).toMatchObject({ verified: false, profile: null });
    // Sin la edad verificada no se sube ni una foto (NUC-06).
    await upload(marta.auth).expect(403);

    await verify(marta.auth);
    await verify(laia.auth);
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

    // Con el id de una cuenta (de Social, por ejemplo) no se averigua si usa Citas.
    await http().get(`/v1/citas/profiles/${marta.accountId}`).set(laia.auth).expect(404);
    const martaProfile = await profileIdOf(service<Citas>(CITAS), marta.accountId);
    const seen = await http().get(`/v1/citas/profiles/${martaProfile}`).set(laia.auth).expect(200);
    expect(seen.body).toMatchObject({
      accountId: martaProfile,
      username: '',
      own: false,
      birthDate: null,
      job: 'Enfermera',
    });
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
    expect(after.body.preferences).toEqual({ ...preferences, intentions: [] });

    // La copia de datos lleva el perfil abierto (con la fecha de nacimiento) y las preferencias.
    const copy = await http()
      .post('/v1/privacy/export')
      .set(marta.auth)
      .send({ sections: ['dating'] })
      .expect(200);
    expect(copy.body.sections.dating.profile).toMatchObject({ own: true, job: 'Enfermera' });
    expect(copy.body.sections.dating.profile.birthDate).not.toBeNull();
    expect(copy.body.sections.dating.preferences).toMatchObject([{ interestedIn: ['mujer'] }]);

    await upload(marta.auth, 'voice', Buffer.from('no soy un audio')).expect(400);
    await http().delete('/v1/citas/profile').set(marta.auth).expect(204);
    await http().get(`/v1/citas/profiles/${martaProfile}`).set(laia.auth).expect(404);
  });

  test('Descubrir con distancia, like con comentario, match, deshacerlo y bloqueo', async () => {
    await start();
    const datingUser = async (username: string, location: { lat: number; lon: number }) => {
      const person = await user(username);
      await verify(person.auth);
      await http()
        .put('/v1/citas/profile')
        .set(person.auth)
        .send(await profileOf(person.auth))
        .expect(200);
      await http().put('/v1/citas/location').set(person.auth).send(location).expect(204);
      return person;
    };
    const marta = await datingUser('martasoler', { lat: 41.6176, lon: 0.62 });
    const laia = await datingUser('laiagiro', { lat: 41.62, lon: 0.64 });

    const martaProfile = await profileIdOf(service<Citas>(CITAS), marta.accountId);
    const laiaProfile = await profileIdOf(service<Citas>(CITAS), laia.accountId);

    const discover = await http().get('/v1/citas/discover').set(marta.auth).expect(200);
    expect(discover.body).toMatchObject({
      superlikesLeft: 1,
      cards: [{ distanceKm: 5, profile: { accountId: laiaProfile, username: '' } }],
    });
    const like = (auth: Record<string, string>, targetId: string, superlike = false) =>
      http()
        .post('/v1/citas/likes')
        .set(auth)
        .send({
          targetId,
          item: { kind: 'respuesta', prompt: 'domingo' },
          comment: 'Yo también soy de vermut',
          superlike,
        });
    expect((await like(marta.auth, laiaProfile, true).expect(200)).body).toEqual({
      match: false,
      superlikesLeft: 0,
    });
    await http()
      .post('/v1/citas/likes')
      .set(laia.auth)
      .send({ targetId: martaProfile, item: null, comment: 'x'.repeat(141), superlike: false })
      .expect(400);
    expect((await like(laia.auth, martaProfile).expect(200)).body.match).toBe(true);
    const matches = await http().get('/v1/citas/matches').set(marta.auth).expect(200);
    expect(matches.body).toMatchObject({
      likesReceived: 0,
      matches: [
        { profile: { accountId: laia.accountId }, theirComment: 'Yo también soy de vermut' },
      ],
    });

    const one = await http().get(`/v1/citas/matches/${laia.accountId}`).set(marta.auth).expect(200);
    expect(one.body).toEqual(matches.body.matches[0]);
    // Recién hecho el match, la app llega aquí con el id del perfil que tenía delante.
    const same = await http().get(`/v1/citas/matches/${laiaProfile}`).set(marta.auth).expect(200);
    expect(same.body).toEqual(one.body);
    const open = await http().get('/v1/citas/matches/ids').set(marta.auth).expect(200);
    expect(open.body).toEqual({ accountIds: [laia.accountId] });
    const current = await http()
      .get('/v1/citas/matches/ids')
      .set({ ...marta.auth, [APP_CONTRACT_HEADER]: '1' })
      .expect(200);
    expect(current.body).toEqual({ accountIds: [laia.accountId], suspended: [] });

    // Repetirlo no falla: el móvil lo reintenta y la otra persona puede haberlo hecho antes.
    await http().delete(`/v1/citas/matches/${laia.accountId}`).set(marta.auth).expect(204);
    await http().delete(`/v1/citas/matches/${laia.accountId}`).set(marta.auth).expect(204);
    await http().get(`/v1/citas/matches/${laia.accountId}`).set(marta.auth).expect(404);
    // Ya no se ven, pero durante 30 días se puede denunciar a la otra persona.
    const ended = await http().get('/v1/citas/matches/ended').set(laia.auth).expect(200);
    expect(ended.body).toMatchObject({ people: [{ accountId: marta.accountId }] });
    await http()
      .post('/v1/citas/reports')
      .set(laia.auth)
      .send({ targetId: marta.accountId, reason: 'acoso', details: null, messages: [] })
      .expect(201);
    await http().post('/v1/blocks').set(laia.auth).send({ accountId: marta.accountId }).expect(204);
    await http()
      .post('/v1/citas/passes')
      .set(marta.auth)
      .send({ targetId: laia.accountId })
      .expect(204);
  });

  test('pausa, ocultarse de contactos, plan simulado y likes recibidos', async () => {
    await start();
    const datingUser = async (username: string) => {
      const person = await user(username);
      await verify(person.auth);
      await http()
        .put('/v1/citas/profile')
        .set(person.auth)
        .send(await profileOf(person.auth))
        .expect(200);
      return person;
    };
    const marta = await datingUser('martasoler');
    const laia = await datingUser('laiagiro');
    const discovered = async () =>
      (await http().get('/v1/citas/discover').set(marta.auth).expect(200)).body.cards.length;

    await http()
      .put('/v1/citas/visibility')
      .set(laia.auth)
      .send({ paused: true, incognito: false })
      .expect(204);
    expect(await discovered()).toBe(0);
    await http()
      .put('/v1/citas/visibility')
      .set(laia.auth)
      .send({ paused: false, incognito: false })
      .expect(204);

    await http()
      .put('/v1/citas/hidden/contacts')
      .set(marta.auth)
      .send({ phones: ['612000'] })
      .expect(400);
    const hidden = await http()
      .put('/v1/citas/hidden/contacts')
      .set(marta.auth)
      .send({ phones: [laia.phone] })
      .expect(200);
    expect(hidden.body).toEqual({ contacts: 1, people: [] });
    expect(await discovered()).toBe(0);
    await http().delete('/v1/citas/hidden/contacts').set(marta.auth).expect(204);
    expect(await discovered()).toBe(1);

    // Con el perfil retirado por moderación no se usa Citas (SEG-63): queda ver el estado y
    // protegerse (denunciar, deshacer un match).
    await service<Citas>(CITAS).moderation.remove('perfil', marta.accountId);
    await http().get('/v1/citas/discover').set(marta.auth).expect(403);
    await http().get('/v1/citas/matches').set(marta.auth).expect(403);
    await http().get('/v1/citas/hidden').set(marta.auth).expect(403);
    await upload(marta.auth).expect(403);
    await http().get('/v1/citas/status').set(marta.auth).expect(200);
    await http().delete(`/v1/citas/matches/${laia.accountId}`).set(marta.auth).expect(204);
    await service<Citas>(CITAS).moderation.restore('perfil', marta.accountId);
    expect(await discovered()).toBe(1);

    await http()
      .post('/v1/citas/likes')
      .set(laia.auth)
      .send({
        targetId: await profileIdOf(service<Citas>(CITAS), marta.accountId),
        ...{ item: null, comment: null, superlike: false },
      })
      .expect(200);
    const free = await http().get('/v1/citas/likes/received').set(marta.auth).expect(200);
    expect(free.body).toMatchObject({ visible: false, likes: [{ profile: null }] });
    await http().put('/v1/citas/plan').set(marta.auth).send({ plan: 'oro' }).expect(400);
    await http().put('/v1/citas/plan').set(marta.auth).send({ plan: 'plus' }).expect(400);
    await http()
      .put('/v1/citas/plan')
      .set(marta.auth)
      .send({ plan: 'plus', purchase: { platform: 'ios', receipt: 'simulado:citas.plus.mensual' } })
      .expect(204);
    const plus = await http().get('/v1/citas/likes/received').set(marta.auth).expect(200);
    expect(plus.body.likes[0].profile).toMatchObject({
      accountId: await profileIdOf(service<Citas>(CITAS), laia.accountId),
      username: '',
    });
    const status = await http().get('/v1/citas/status').set(marta.auth).expect(200);
    expect(status.body).toMatchObject({ plan: 'plus', visibility: { paused: false } });
  });

  test('con el pilar en pausa se puede salir y protegerse, y nada más (INT-09)', async () => {
    await start();
    const marta = await user('martasoler');
    await verify(marta.auth);
    await http()
      .put('/v1/citas/profile')
      .set(marta.auth)
      .send(await profileOf(marta.auth))
      .expect(200);
    service<FlagService>(FlagService as never).pause(['citas']);
    await http().get('/v1/citas/status').set(marta.auth).expect(404);
    await http().get('/v1/citas/discover').set(marta.auth).expect(404);
    await http().delete('/v1/citas/plan').set(marta.auth).expect(204);
    await http().delete(`/v1/citas/matches/${marta.accountId}`).set(marta.auth).expect(204);
    await http().delete('/v1/citas/profile').set(marta.auth).expect(204);
  });

  test('con el pilar apagado las rutas no existen', async () => {
    await start('social');
    const marta = await user('martasoler');
    await http().get('/v1/citas/status').set(marta.auth).expect(404);
  });
});
