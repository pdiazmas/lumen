import { citasAppHarness } from '../testing/citas-app';

const { start, http, user, staffAuth, sent } = citasAppHarness();

test('quien no puede entrar escribe a soporte y le contestan por correo (USO-05)', async () => {
  await start('', { moderation: true, support: true });
  const marta = await user('martasoler');
  const contact = (email: string) =>
    http()
      .post('/v1/support/contact')
      .send({ email, subject: 'No puedo entrar', text: 'Soy @martasoler.', language: 'en' })
      .expect(201);
  // Exista o no una cuenta con ese correo, contesta lo mismo.
  expect((await contact('nadie@example.test')).body).toEqual({ ref: 'S-1' });
  expect((await contact('martasoler@example.test')).body).toEqual({ ref: 'S-2' });
  await http().get('/v1/support/cases').set(marta.auth).expect(200, []);

  const auth = await staffAuth('soporte');
  const queue = await http().get('/v1/admin/support/cases').set(auth).expect(200);
  expect(queue.body.cases).toHaveLength(2);
  const [item] = queue.body.cases;
  expect(item).toMatchObject({ accountId: null, username: null });
  const path = `/v1/admin/support/cases/${item.id}`;
  const read = await http().get(path).set(auth).expect(200);
  expect(read.body.email).toBe('nadie@example.test');
  // Sin saber quién es no hay a quién llamar, ni el caso abre la ficha de nadie.
  await http().post(`${path}/call`).set(auth).expect(404);
  await http()
    .post('/v1/admin/access')
    .set(auth)
    .send({
      accountId: marta.accountId,
      scope: 'caso',
      caseRef: item.ref,
      justification: 'Dice que es ella',
    })
    .expect(({ status }) => expect(status).toBeGreaterThanOrEqual(400));

  const seenAt = read.body.case.updatedAt;
  await http()
    .post(`${path}/messages`)
    .set(auth)
    .send({ text: 'Puedes recuperarla.', seenAt })
    .expect(204);
  expect(sent().at(-1)).toMatchObject({
    template: 'support_reply',
    vars: { ref: 'S-1', text: 'Puedes recuperarla.' },
  });
  const after = await http().get(path).set(auth).expect(200);
  expect(after.body.case.status).toBe('resuelto');
  await http().post(`${path}/reopen`).set(auth).expect(204);

  // Lo pide quien lo escribió, y del intento repetido queda dicho que no se hizo (SOP-10).
  await http().delete(path).set(auth).expect(204);
  await http().get(path).set(auth).expect(404);
  const answered = queue.body.cases[1];
  await http()
    .post(`/v1/admin/support/cases/${answered.id}/resolve`)
    .set(auth)
    .send({ seenAt: '2026-01-01T00:00:00.000Z' })
    .expect(409);
  const boss = await staffAuth('seguridad');
  const log = await http().get('/v1/admin/platform/audit').set(boss).expect(200);
  const actions = log.body.entries.map((e: { action: string }) => e.action);
  expect(actions).toContain('Caso de soporte borrado');
  expect(actions).toContain('No se hizo: Caso resuelto');

  // Cuando Marta pone ese correo en su cuenta, lo que escribió con él sale en su copia.
  const started = await http()
    .post('/v1/account/contacts')
    .set(marta.auth)
    .send({ contact: { channel: 'email', destination: 'martasoler@example.test' } })
    .expect(({ status }) => expect(status).toBeLessThan(300));
  await http()
    .post('/v1/account/contacts/verify')
    .set(marta.auth)
    .send({ challengeId: started.body.challengeId, code: sent().at(-1)?.vars.code })
    .expect(({ status }) => expect(status).toBeLessThan(300));
  const copy = await http()
    .post('/v1/privacy/export')
    .set(marta.auth)
    .send({ sections: ['account'] })
    .expect(200);
  expect(copy.body.sections.account.support).toHaveLength(1);
});
