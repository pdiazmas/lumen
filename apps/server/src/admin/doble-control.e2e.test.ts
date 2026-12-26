import { createDatingProfile, profileIdOf } from '@lumen/citas/testing';
import { enrollMember } from '@lumen/staff/testing';
import { citasAppHarness } from '../testing/citas-app';

const WEEK_AND_A_DAY = 8 * 24 * 60 * 60_000;
const CLOSING = {
  action: 'cerrar',
  ground: 'condiciones',
  statement: 'Suplanta a otra persona con sus fotos, algo que prohíben las condiciones.',
};

describe('decisiones de dos personas (SEG-56) y cuentas propias (PER-14)', () => {
  const { start, http, user, verify, citas, staff, staffClock, verifier } = citasAppHarness();

  /** Seguridad y tres de Operaciones, que ya llevan más de una semana en el equipo. */
  async function team() {
    const clock = staffClock();
    clock.offsetMs = -WEEK_AND_A_DAY;
    const boss = await enrollMember(staff(), await staff().keys.bootstrapInvite('Rosa F.'));
    const ids = [boss.memberId];
    for (const name of ['Núria V.', 'Marc T.', 'Ana P.']) {
      const request = { name, role: 'operaciones' as const };
      const invite = await staff().keys.invite(boss.memberId, request);
      ids.push((await enrollMember(staff(), invite)).memberId);
    }
    clock.offsetMs = 0;
    const people = [];
    for (const id of ids) {
      const { token } = await staff().sessions.open(id);
      people.push({ id, auth: { Authorization: `Bearer ${token}` } });
    }
    return people as [Person, Person, Person, Person];
  }
  type Person = { id: string; auth: { Authorization: string } };

  const stateOf = async (id: string, { auth }: Person) =>
    (await http().get(`/v1/admin/people/accounts?q=${id}`).set(auth).expect(200)).body[0].status;

  test('cerrar una cuenta se propone, restringe ya y lo aprueba otra persona', async () => {
    await start('', { moderation: true, dualControl: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    for (const { auth, accountId } of [marta, laia]) {
      await verify(auth);
      await createDatingProfile(citas(), accountId);
    }
    await http()
      .post('/v1/citas/reports')
      .set(marta.auth)
      .send({
        targetId: await profileIdOf(citas(), laia.accountId),
        reason: 'perfil-falso',
        details: null,
        messages: [],
      })
      .expect(201);
    const [boss, nuria, marc, ana] = await team();
    const { cases } = (await http().get('/v1/admin/moderation/cases').set(nuria.auth)).body;
    const url = `/v1/admin/moderation/cases/${cases[0].id}`;
    const post = (who: Person, path: string, body: object) =>
      http().post(`${url}/${path}`).set(who.auth).send(body);
    const proposal = async () =>
      (await http().get(url).set(marc.auth).expect(200)).body.secondPerson.proposal;

    await post(nuria, 'decision', { ...CLOSING, seen: 0 }).expect(204);
    expect(await stateOf(laia.accountId, nuria)).toBe('restringida');
    const first = await proposal();
    expect(first).toMatchObject({ by: { name: 'Núria V.' }, decision: CLOSING });
    // Mientras espera, ni la aprueba quien la hizo ni se decide otra cosa.
    await post(nuria, 'proposal', { id: first.id, approve: true, seen: 0 }).expect(403);
    await post(marc, 'decision', { ...CLOSING, seen: 0, action: 'avisar' }).expect(409);

    // Rechazada, el caso sigue abierto y la cuenta restringida hasta la nueva decisión.
    await post(marc, 'proposal', { id: first.id, approve: false, seen: 0 }).expect(204);
    expect(await stateOf(laia.accountId, nuria)).toBe('restringida');
    await post(marc, 'proposal', { id: first.id, approve: true, seen: 0 }).expect(409);

    // Rechazarla cambia el caso: hay que haberlo vuelto a leer (REP9-01).
    await post(nuria, 'decision', { ...CLOSING, seen: 0 }).expect(409);
    const { revision: seen } = (await http().get(url).set(nuria.auth).expect(200)).body;
    await post(nuria, 'decision', { ...CLOSING, seen }).expect(204);
    const list = async (who: Person, path = 'cases/closings') =>
      (await http().get(`/v1/admin/moderation/${path}`).set(who.auth).expect(200)).body;
    expect(await list(marc)).toMatchObject([{ id: cases[0].id }]);
    // Está en esa lista y no en la cola: «Siguiente caso» no puede quedarse en él (VIS-01).
    expect(await list(marc, 'cases')).toEqual({ cases: [], total: 0, next: null });
    const second = await proposal();
    await post(marc, 'proposal', { id: second.id, approve: true, seen }).expect(204);
    expect(await stateOf(laia.accountId, nuria)).toBe('cerrada');
    const { decisions } = (await http().get(url).set(marc.auth).expect(200)).body;
    expect(decisions).toMatchObject([
      { action: 'restringir' },
      { action: 'restringir' },
      { action: 'cerrar', staffId: nuria.id, approvedBy: marc.id },
    ]);

    // Reclamar un cierre de dos personas lo resuelve una tercera, y nunca la propia afectada.
    const account = (username: string | null) =>
      http().post(`/v1/admin/staff/${ana.id}/account`).set(boss.auth).send({ username });
    for (const username of ['nadie_se_llama_asi', 'laia']) await account(username).expect(404);
    // Tampoco lleva el caso quien puso la denuncia.
    for (const username of ['martasoler', 'laiagiro']) {
      await account(username).expect(204);
      await post(ana, 'reopen', {}).expect(403);
      const denied = await http().get(url).set(ana.auth).expect(403);
      expect(denied.body.error.code).toBe('OWN_ACCOUNT');
    }
    // Reabierto, sale en la cola de los demás y no en la de quien no lo podría abrir.
    const reopened = await post(marc, 'reopen', {}).expect(200);
    expect(reopened.body).toEqual({ id: cases[0].id });
    expect(await list(marc, 'cases')).toMatchObject({ cases: [{ id: cases[0].id }], total: 1 });
    expect(await list(ana, 'cases')).toEqual({ cases: [], total: 0, next: null });
  });

  test('si la persona gana la reclamación, el cierre propuesto ya no espera a nadie', async () => {
    await start('', { moderation: true, dualControl: true });
    const [marta, laia] = [await user('martasoler'), await user('laiagiro')];
    await http()
      .post('/v1/reports')
      .set(marta.auth)
      .send({ accountId: laia.accountId, reason: 'suplantacion', block: false })
      .expect(201);
    const [, nuria, marc] = await team();
    const get = async (path: string) =>
      (await http().get(`/v1/admin/moderation/${path}`).set(marc.auth).expect(200)).body;
    const [{ id }] = (await get('cases')).cases;
    await http()
      .post(`/v1/admin/moderation/cases/${id}/decision`)
      .set(nuria.auth)
      .send({ ...CLOSING, seen: 0 })
      .expect(204);
    expect(await get('cases/closings')).toHaveLength(1);
    await http()
      .post(`/v1/moderation/${id}/appeals`)
      .set(laia.auth)
      .send({ text: 'Las fotos son mías, puedo enseñar mi documento.' })
      .expect(201);
    const [appeal] = await get('appeals');
    await http()
      .post(`/v1/admin/moderation/appeals/${appeal.id}`)
      .set(marc.auth)
      .send({ outcome: 'revocada', resolution: 'Las fotos son suyas: se levanta la medida.' })
      .expect(204);
    expect(await get('cases/closings')).toEqual([]);
    expect((await get(`cases/${id}`)).secondPerson.proposal).toBeNull();
  });

  test('una identidad con dudas la confirman dos personas', async () => {
    await start('', { moderation: true, dualControl: true });
    const marta = await user('martasoler');
    verifier().outcome = 'needs_review';
    await verify(marta.auth);
    const [, nuria, marc] = await team();
    const queue = async () => (await http().get('/v1/admin/people/kyc').set(marc.auth)).body;
    const url = `/v1/admin/people/kyc/${(await queue())[0].sessionId}`;

    // Lo de alguien menor de edad no lo aprueban ni dos: ni se propone.
    const checks = { documentAuthentic: true, adult: false, faceMatch: 0.98, noDuplicates: true };
    const minor = jest.spyOn(verifier(), 'checks').mockResolvedValue(checks);
    await http().post(url).set(nuria.auth).send({ outcome: 'aprobar' }).expect(409);
    minor.mockRestore();
    await http().post(url).set(nuria.auth).send({ outcome: 'aprobar' }).expect(204);
    const [review] = await queue();
    expect(review.secondPerson).toMatchObject({ needed: true, proposal: { by: { id: nuria.id } } });
    await http().post(url).set(marc.auth).send({ outcome: 'rechazar' }).expect(409);
    const answer = { id: review.secondPerson.proposal.id, approve: true };
    await http().post(`${url}/proposal`).set(nuria.auth).send(answer).expect(403);
    await http().post(`${url}/proposal`).set(marc.auth).send(answer).expect(204);
    expect(await queue()).toEqual([]);
    const found = await http().get('/v1/admin/people/accounts?q=martasoler').set(marc.auth);
    expect(found.body).toMatchObject([{ verification: 'approved' }]);
  });
});
