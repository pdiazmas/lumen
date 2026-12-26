import type { ChatContent } from '@lumen/contracts';
import { citasAppHarness, PIXEL } from '@lumen/server/testing';

type Auth = Record<string, string>;

/**
 * Recorrido completo de Citas (puerta de las fases 4 y 5): dos personas se dan de alta, verifican
 * su identidad, crean el perfil, se encuentran en Descubrir, hacen match, se escriben cifrado y una
 * denuncia a la otra; el equipo decide y las dos ven el resultado.
 */
describe('recorrido de Citas', () => {
  const { start, http, user, verify, phone, staffAuth } = citasAppHarness();

  async function datingPerson(username: string, lat: number) {
    const person = await user(username);
    await verify(person.auth);
    const photoIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const photo = await http()
        .put('/v1/citas/media/photo')
        .set(person.auth)
        .set('Content-Type', 'application/octet-stream')
        .send(PIXEL)
        .expect(200);
      photoIds.push(photo.body.id);
    }
    await http()
      .put('/v1/citas/profile')
      .set(person.auth)
      .send({
        birthDate: '1997-03-02',
        gender: 'mujer',
        intention: 'pareja',
        job: 'Arquitecta',
        city: 'Lleida',
        photoIds,
        answers: [{ prompt: 'domingo', kind: 'texto', text: 'Ruta en bici y vermut' }],
        sensitiveConsent: true,
      })
      .expect(200);
    await http()
      .put('/v1/citas/preferences')
      .set(person.auth)
      .send({
        interestedIn: ['mujer'],
        ageMin: 25,
        ageMax: 35,
        maxDistanceKm: 30,
        expandRange: false,
      })
      .expect(200);
    await http().put('/v1/citas/location').set(person.auth).send({ lat, lon: 0.62 }).expect(204);
    return person;
  }

  /** El id con el que se ve a la única persona de Descubrir: sin match, no es el de su cuenta. */
  const discoverOne = async (auth: Auth) => {
    const discover = await http().get('/v1/citas/discover').set(auth).expect(200);
    expect(discover.body.cards).toHaveLength(1);
    return discover.body.cards[0].profile.accountId as string;
  };

  const like = (auth: Auth, targetId: string, comment: string | null) =>
    http()
      .post('/v1/citas/likes')
      .set(auth)
      .send({
        targetId,
        item: comment ? { kind: 'respuesta', prompt: 'domingo' } : null,
        comment,
        superlike: false,
      })
      .expect(200);

  const text = (value: string): ChatContent => ({
    v: 1,
    id: crypto.randomUUID(),
    sentAt: new Date().toISOString(),
    mode: 'dating',
    kind: 'text',
    text: value,
  });

  test('perfil, match, chat cifrado, denuncia y decisión', async () => {
    await start('social,citas', { moderation: true, messaging: true });
    const marta = await datingPerson('martasoler', 41.6176);
    const laia = await datingPerson('laiagiro', 41.62);

    const seenByMarta = await discoverOne(marta.auth);
    expect(seenByMarta).not.toBe(laia.accountId);
    expect((await like(marta.auth, seenByMarta, 'Yo también soy de vermut')).body.match).toBe(
      false,
    );
    expect((await like(laia.auth, await discoverOne(laia.auth), null)).body.match).toBe(true);

    const notices = await http().get('/v1/notices').set(marta.auth).expect(200);
    expect(notices.body.notices).toMatchObject([
      { kind: 'citas.match', actors: [{ username: 'laiagiro' }] },
    ]);
    const matches = await http().get('/v1/citas/matches').set(laia.auth).expect(200);
    expect(matches.body.matches).toMatchObject([
      { profile: { accountId: marta.accountId }, theirComment: 'Yo también soy de vermut' },
    ]);

    const martaPhone = await phone(marta);
    const laiaPhone = await phone(laia);
    await martaPhone.send(laia.accountId, text('¿Un vermut el sábado en la Seu Vella?'));
    const relayed = await http().get('/v1/messaging/messages').set(laia.auth).expect(200);
    expect(JSON.stringify(relayed.body)).not.toContain('vermut');
    const received = await laiaPhone.fetch();
    expect(received.messages.map((m) => m.content)).toMatchObject([
      { mode: 'dating', text: '¿Un vermut el sábado en la Seu Vella?' },
    ]);

    await http()
      .post('/v1/citas/reports')
      .set(laia.auth)
      .send({
        targetId: marta.accountId,
        reason: 'acoso',
        details: 'Insiste aunque le he dicho que no',
        messages: [],
      })
      .expect(201);
    const moderator = await staffAuth('moderacion');
    const queue = await http().get('/v1/admin/moderation/cases').set(moderator).expect(200);
    expect(queue.body.cases).toMatchObject([{ origin: 'citas', target: 'perfil', reports: 1 }]);
    await http()
      .post(`/v1/admin/moderation/cases/${queue.body.cases[0].id}/decision`)
      .set(moderator)
      .send({
        action: 'retirar',
        ground: 'condiciones',
        statement: 'Los mensajes insistentes tras una negativa van contra las normas de Citas.',
        seen: 0,
      })
      .expect(204);

    await http().get(`/v1/citas/profiles/${marta.accountId}`).set(laia.auth).expect(404);
    const reported = await http().get('/v1/moderation').set(marta.auth).expect(200);
    expect(reported.body.decisions[0].decision).toMatchObject({ action: 'retirar' });
    const reporter = await http().get('/v1/moderation').set(laia.auth).expect(200);
    expect(reporter.body.reports[0].decision.action).toBe('retirar');
  });
});
