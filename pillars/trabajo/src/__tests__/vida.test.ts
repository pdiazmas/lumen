import {
  DAY,
  LAIA,
  MARTA,
  OFFER,
  POL,
  SHIFT_DAY,
  UNTIL_SHIFT,
  bank,
  env,
  finalist,
  handOver,
  identity,
  join,
  laiaCompany,
  later,
  noticesOf,
  offer,
  profile,
  search,
  sentShift,
  signedShift,
  trabajo,
} from './harness';

const EMPTY = { coverLetter: '', answers: [] };
const refusal = (code: string) => ({ code });
const PLAN = { startsAt: '19:30', hours: 5, place: 'Carrer Major 1, Lleida' };
const steady = (change: Parameters<typeof offer>[0] = {}) => offer({ questions: [], ...change });
const turn = (change: Parameters<typeof offer>[0] = {}) =>
  steady({
    title: 'Refuerzo de barra',
    contract: 'turno',
    schedule: 'horas',
    shiftDate: SHIFT_DAY,
    shiftPlan: PLAN,
    salary: { minCents: 1100, maxCents: 1300, period: 'hora', agreement: 'Hostelería' },
    ...change,
  });
const actions = async (companyId: string) =>
  (await trabajo().companies.activity(LAIA, companyId)).activity.map((entry) => entry.action);

/** Marta, finalista de un puesto fijo, y cómo enviarle el contrato. */
async function steadyFinalist(jobId: string) {
  await trabajo().profiles.save(MARTA, profile());
  const { id } = await trabajo().applications.apply(MARTA, jobId, EMPTY);
  await trabajo().applications.setStatus(LAIA, id, 'finalista');
  const send = (startsOn: string) =>
    trabajo().contracts.offer(LAIA, id, { startsOn, hours: null, terms: '' });
  return { id, send };
}

describe('Un contrato firmado que no se cumple (TRA-26, D-239)', () => {
  it('la persona renuncia antes del día y la empresa se entera', async () => {
    const { id, company, applicationId } = await signedShift();
    const done = await trabajo().contracts.cancel(MARTA, id);
    expect(done.cancelled?.by).toBe('trabajador');
    expect(await noticesOf(LAIA)).toEqual(['trabajo.signed:renuncia']);
    expect((await trabajo().stats.ofCompany(LAIA, company.id)).contractsSigned).toBe(0);
    // La candidatura sigue y se le puede enviar otro.
    await expect(trabajo().contracts.offer(LAIA, applicationId, OFFER)).resolves.toBeTruthy();
  });

  it('la empresa solo lo pide: hasta que la persona acepta, se debe', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    await expect(trabajo().contracts.cancel(MARTA, id)).rejects.toMatchObject(refusal('CONFLICT'));
    const asked = await trabajo().contracts.cancel(LAIA, id);
    expect(asked).toMatchObject({ releaseAskedAt: expect.any(String) });
    expect(asked.cancelled).toBeUndefined();
    expect(await noticesOf(MARTA)).toContain('trabajo.voided:peticion');
    await expect(trabajo().assertSettled(LAIA)).rejects.toMatchObject(refusal('SHIFTS_UNPAID'));
    await trabajo().contracts.cancel(MARTA, id);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject(refusal('CONFLICT'));
    await expect(trabajo().contracts.rate(MARTA, id, { stars: 1 })).rejects.toMatchObject(
      refusal('CONFLICT'),
    );
    expect(bank.paid).toEqual([]);
  });

  it('pagado ya no se pide ni se renuncia', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    await trabajo().contracts.pay(LAIA, id);
    for (const who of [LAIA, MARTA]) {
      await expect(trabajo().contracts.cancel(who, id)).rejects.toMatchObject(refusal('CONFLICT'));
    }
  });

  it('si la empresa anula uno sin firmar, la persona lo sabe; si le envía otro, solo ese', async () => {
    const { id, applicationId } = await sentShift();
    await trabajo().contracts.cancel(LAIA, id);
    expect(await noticesOf(MARTA)).toContain('trabajo.voided:anulado');
    await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    expect(await noticesOf(MARTA)).not.toContain('trabajo.voided:anulado');
  });
});

describe('Firmar a tiempo (TRA-26)', () => {
  it('pasado el día ni se envía ni se firma, y su aviso se va', async () => {
    const { id, applicationId } = await sentShift();
    later(UNTIL_SHIFT + DAY);
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]).toMatchObject({
      expired: true,
    });
    expect(await noticesOf(MARTA)).not.toContain('trabajo.contract:null');
    await expect(trabajo().contracts.sign(MARTA, id)).rejects.toMatchObject(refusal('CONFLICT'));
    await expect(trabajo().contracts.offer(LAIA, applicationId, OFFER)).rejects.toMatchObject(
      refusal('VALIDATION_FAILED'),
    );
  });

  it('el de un puesto fijo que caducó deja enviar otro', async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, steady());
    const { send } = await steadyFinalist(job.id);
    await send('2026-12-22');
    await expect(send('2026-12-28')).rejects.toMatchObject(refusal('CONFLICT'));
    later(3 * DAY);
    expect((await trabajo().applications.applicants(LAIA, job.id)).applicants[0]!.contracted).toBe(
      false,
    );
    await send('2026-12-28');
  });

  it('con la oferta retirada por denuncias, la firma espera', async () => {
    const { id, job } = await sentShift();
    await trabajo().moderation.remove('oferta', job.id);
    await expect(trabajo().contracts.sign(MARTA, id)).rejects.toMatchObject(refusal('JOB_CLOSED'));
    await trabajo().moderation.restore('oferta', job.id);
    await trabajo().contracts.sign(MARTA, id);
  });

  it('un contrato de otro año cumple el mínimo de ese año', async () => {
    const company = await laiaCompany();
    const low = { minCents: 1_709_400, maxCents: 1_709_400, period: 'anual' as const };
    const job = await trabajo().jobs.publish(
      LAIA,
      company.id,
      steady({ salary: { ...low, agreement: 'Hostelería' } }),
    );
    const { send } = await steadyFinalist(job.id);
    await expect(send('2027-01-04')).rejects.toMatchObject(refusal('SALARY_BELOW_MINIMUM'));
    await send('2026-12-28');
  });

  it('a una cuenta con una medida no se la contrata ni se le escribe', async () => {
    const { applicationId, job } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    identity.restricted.add(MARTA);
    expect(
      (await trabajo().applications.applicants(LAIA, job.id)).applicants[0]!.chatWith,
    ).toBeNull();
    await expect(trabajo().contracts.offer(LAIA, applicationId, OFFER)).rejects.toMatchObject(
      refusal('CONFLICT'),
    );
  });

  it('a quien no tiene cuenta donde cobrar se le dice', async () => {
    bank.without.add(MARTA);
    await signedShift();
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]).toMatchObject({
      needsAccount: true,
    });
    bank.without.clear();
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]!.needsAccount).toBeUndefined();
  });
});

describe('Bajas (NUC-14)', () => {
  it('si se va la dueña, el turno que no ha llegado se anula, aunque se firmara a la vez', async () => {
    const { id } = await signedShift();
    await trabajo().purgeAccount(LAIA);
    expect(
      (await trabajo().contracts.listMine(MARTA)).contracts.find((c) => c.id === id),
    ).toMatchObject({
      cancelled: { by: 'empresa' },
    });
    expect(await noticesOf(MARTA)).toContain('trabajo.voided:anulado');
  });

  it('si se va la persona contratada, la empresa lo ve anulado y sin su nombre', async () => {
    const { company } = await signedShift();
    await trabajo().purgeAccount(MARTA);
    const [left] = (await trabajo().contracts.ofCompany(LAIA, company.id)).contracts;
    expect(left).toMatchObject({ cancelled: { by: 'trabajador' }, workerGone: true });
    expect((await actions(company.id))[0]).toBe('contrato-renunciado');
    expect(await noticesOf(LAIA)).toEqual(['trabajo.signed:renuncia']);
  });

  it('de lo que nunca firmó no quedan las condiciones que le escribieron', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await trabajo().contracts.offer(LAIA, applicationId, { ...OFFER, terms: 'Para Marta Vila' });
    await trabajo().purgeAccount(MARTA);
    const { rows } = await env.client.query(`select terms from trabajo.contracts`);
    expect(rows).toEqual([{ terms: '' }]);
  });

  it('hereda quien puede atenderla, no quien tiene una medida', async () => {
    const company = await laiaCompany();
    await join(company.id, MARTA, 'marta');
    await join(company.id, POL, 'pol');
    identity.restricted.add(MARTA);
    await trabajo().purgeAccount(LAIA);
    expect((await trabajo().companies.mine(POL))[0]!.role).toBe('propietario');
    expect((await trabajo().companies.mine(MARTA))[0]!.role).toBe('gestor');
  });

  it('la copia lleva la pregunta y la oferta, y nada de a quién se invitó', async () => {
    const company = await laiaCompany();
    const { id, questions } = await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().profiles.save(MARTA, profile());
    const answers = [{ questionId: questions[0]!.id, answer: 'Sí' }];
    await trabajo().applications.apply(MARTA, id, { coverLetter: 'Hola', answers });
    expect((await trabajo().exportAccount(MARTA))?.applicationForms).toMatchObject([
      {
        job: 'Ayudante de cocina',
        coverLetter: 'Hola',
        answers: [{ question: '¿Tienes carné de manipulador?', answer: 'Sí' }],
      },
    ]);
    await join(company.id, POL, 'pol');
    const mine = JSON.stringify(await trabajo().exportAccount(LAIA));
    expect(mine).not.toContain('@pol');
    expect(mine).not.toContain(POL);
  });
});

describe('Una empresa que nadie atiende (NUC-25, TRV-07)', () => {
  const state = async (companyId: string) => ({
    found: (await search(MARTA, { company: companyId })).length,
    unseen: Boolean((await trabajo().companies.mine(POL))[0]!.unseen),
  });

  it('con la dueña congelada sigue abierta si hay un gestor; con una medida, no', async () => {
    const company = await laiaCompany();
    await trabajo().jobs.publish(LAIA, company.id, steady());
    await join(company.id, POL, 'pol');
    identity.inactive.add(LAIA);
    expect(await state(company.id)).toEqual({ found: 1, unseen: false });
    identity.restricted.add(LAIA);
    expect(await state(company.id)).toEqual({ found: 0, unseen: true });
    await expect(
      trabajo().jobs.publish(POL, company.id, steady({ title: 'Otra' })),
    ).rejects.toMatchObject(refusal('COMPANY_UNSEEN'));
  });

  it('sus ofertas no vacían la búsqueda de las demás, y las páginas no repiten ni saltan', async () => {
    const good = await laiaCompany();
    const publish = (owner: string, companyId: string, title: string) =>
      trabajo().jobs.publish(owner, companyId, steady({ title, description: 'Xilofonista' }));
    for (let i = 0; i < 5; i += 1) await publish(LAIA, good.id, `Buena ${i}`);
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    for (const name of ['Bar Uno', 'Bar Dos', 'Bar Tres']) {
      const { id } = await trabajo().companies.create(POL, {
        name,
        sector: 'hosteleria',
        city: 'Lleida',
        description: '',
      });
      for (let i = 0; i < 20; i += 1) await publish(POL, id, `${name} ${i}`);
    }
    const first = await trabajo().jobs.search(MARTA, { q: 'xilofonista' });
    expect(first.jobs).toHaveLength(60);
    const second = await trabajo().jobs.search(MARTA, { q: 'xilofonista', after: first.next });
    expect(second.jobs.map((card) => card.title)).toHaveLength(5);
    expect(second.next).toBeUndefined();
    expect(new Set([...first.jobs, ...second.jobs].map((card) => card.id)).size).toBe(65);
    identity.restricted.add(POL);
    expect(await search(MARTA, { q: 'xilofonista' })).toHaveLength(5);
  });
});

describe('Corregir una oferta (TRA-16, D-240)', () => {
  it('sin nadie inscrito se cambia todo; con gente, ni las condiciones ni las preguntas', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, turn());
    const edit = (change: Parameters<typeof offer>[0]) =>
      trabajo().jobs.update(LAIA, id, turn(change));
    expect(await edit({ title: 'Barra y terraza', shiftDate: '2027-01-10' })).toMatchObject({
      title: 'Barra y terraza',
      shiftDate: '2027-01-10',
      shiftPlan: PLAN,
    });
    await edit({ questions: [{ text: '¿Tienes coche?', options: null }] });
    const { questions } = await trabajo().jobs.get(LAIA, id);
    await trabajo().profiles.save(MARTA, profile());
    const answers = [{ questionId: questions[0]!.id, answer: 'No' }];
    await trabajo().applications.apply(MARTA, id, { coverLetter: '', answers });
    const same = { questions: [{ text: '¿Tienes coche?', options: null }] };
    const kept = await edit({ ...same, description: 'Con cena incluida.' });
    // La pregunta conserva su identificador: la respuesta sigue siendo suya.
    expect(kept.questions).toEqual(questions);
    const lower = { minCents: 1000, maxCents: 1300, period: 'hora' as const, agreement: 'Otro' };
    for (const change of [
      { ...same, shiftDate: '2027-01-11' },
      { ...same, salary: lower },
      { questions: [] },
    ]) {
      await expect(edit(change)).rejects.toMatchObject(refusal('JOB_HAS_APPLICANTS'));
    }
    await expect(edit({ ...same, description: 'Hay una cuota de alta.' })).rejects.toMatchObject(
      refusal('CONTENT_REJECTED'),
    );
    expect((await actions(company.id))[0]).toBe('oferta-editada');
  });

  it('quien no gestiona no la toca; cerrada se corrige, y reabierta vuelve a salir', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, turn());
    await join(company.id, POL, 'pol', 'empleado');
    await expect(trabajo().jobs.update(POL, id, turn())).rejects.toMatchObject(
      refusal('FORBIDDEN'),
    );
    await expect(trabajo().jobs.update(MARTA, id, turn())).rejects.toMatchObject(
      refusal('NOT_FOUND'),
    );
    await Promise.all([trabajo().jobs.close(LAIA, id), trabajo().jobs.close(LAIA, id)]);
    expect((await actions(company.id)).filter((a) => a === 'oferta-cerrada')).toHaveLength(1);
    const better = {
      minCents: 1200,
      maxCents: 1300,
      period: 'hora',
      agreement: 'Hostelería',
    } as const;
    const raised = await trabajo().jobs.update(LAIA, id, turn({ salary: better }));
    expect(raised).toMatchObject({ open: false, salary: { minCents: 1200 } });
    await trabajo().jobs.reopen(LAIA, id);
    expect(await search(MARTA, { company: company.id })).toHaveLength(1);
    await trabajo().jobs.close(LAIA, id);
    later(UNTIL_SHIFT + DAY);
    await expect(trabajo().jobs.reopen(LAIA, id)).rejects.toMatchObject(refusal('JOB_CLOSED'));
  });

  it('enviarla dos veces seguidas no la publica dos veces', async () => {
    const company = await laiaCompany();
    const sent = await Promise.all(
      [1, 2, 3].map(() => trabajo().jobs.publish(LAIA, company.id, turn())),
    );
    expect(new Set(sent.map((job) => job.id)).size).toBe(1);
    later(DAY);
    expect((await trabajo().jobs.publish(LAIA, company.id, turn())).id).not.toBe(sent[0]!.id);
  });

  it('el turno viaja con su hora y su lugar hasta el contrato, y uno muy lejano no se publica', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, turn());
    await trabajo().profiles.save(MARTA, profile());
    const sent = await trabajo().applications.apply(MARTA, id, EMPTY);
    await trabajo().applications.setStatus(LAIA, sent.id, 'finalista');
    expect(await trabajo().contracts.offer(LAIA, sent.id, OFFER)).toMatchObject({
      shiftPlan: PLAN,
    });
    await expect(
      trabajo().jobs.publish(LAIA, company.id, turn({ shiftDate: '2099-01-01' })),
    ).rejects.toMatchObject(refusal('VALIDATION_FAILED'));
  });
});

describe('La empresa cambia (TRA-22, EMP-01)', () => {
  const DATA = { name: 'Taverna Laia', sector: 'comercio' as const, city: 'Reus', description: '' };

  it('sus datos los cambia su dueña; verificada, el nombre no', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    await expect(trabajo().companies.update(POL, company.id, DATA)).rejects.toMatchObject(
      refusal('FORBIDDEN'),
    );
    expect(await trabajo().companies.update(LAIA, company.id, DATA)).toMatchObject(DATA);
    await env.client.query(`update trabajo.companies set verified = true`);
    await trabajo().companies.update(LAIA, company.id, { ...DATA, city: 'Lleida' });
    await expect(
      trabajo().companies.update(LAIA, company.id, { ...DATA, name: 'Otra casa' }),
    ).rejects.toMatchObject(refusal('CONTENT_REJECTED'));
  });

  it('pasa a quien ya la gestiona, y quien la tenía puede irse', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol', 'empleado');
    await expect(handOver(LAIA, company.id, POL)).rejects.toMatchObject(refusal('CONFLICT'));
    await trabajo().companies.removeMember(LAIA, company.id, POL);
    await join(company.id, POL, 'pol');
    await expect(handOver(POL, company.id, POL)).rejects.toMatchObject(refusal('FORBIDDEN'));
    const roles = async () => (await trabajo().companies.team(POL, company.id)).map((m) => m.role);
    await trabajo().companies.offer(LAIA, company.id, POL);
    // Sin aceptar no cambia nada, y quien la recibe se entera de que se la ofrecen.
    expect(await noticesOf(POL)).toEqual(['trabajo.invite:traspaso']);
    expect((await trabajo().companies.mine(POL))[0]).toMatchObject({
      role: 'gestor',
      offered: true,
    });
    await trabajo().companies.dropOffer(POL, company.id);
    await expect(trabajo().companies.acceptOffer(POL, company.id)).rejects.toMatchObject(
      refusal('NOT_FOUND'),
    );
    expect(await noticesOf(POL)).toEqual([]);
    await trabajo().companies.offer(LAIA, company.id, POL);
    await trabajo().companies.dropOffer(LAIA, company.id);
    expect((await trabajo().companies.mine(POL))[0]).not.toHaveProperty('offered');
    await handOver(LAIA, company.id, POL);
    // Aceptarla otra vez es un reintento.
    await trabajo().companies.acceptOffer(POL, company.id);
    expect((await trabajo().companies.mine(POL))[0]).not.toHaveProperty('offered');
    expect(await roles()).toEqual(['propietario', 'gestor']);
    await trabajo().companies.removeMember(LAIA, company.id, LAIA);
  });

  it('la invitación desaparece si hay bloqueo con la dueña', async () => {
    const company = await laiaCompany();
    identity.usernames.set('pol', POL);
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    await trabajo().companies.addMember(LAIA, company.id, { username: 'pol', role: 'gestor' });
    expect(await noticesOf(POL)).toEqual(['trabajo.invite:null']);
    identity.blocked.add(`${POL}|${LAIA}`);
    expect(await noticesOf(POL)).toEqual([]);
    expect(await trabajo().companies.invitations(POL)).toEqual([]);
    await expect(trabajo().companies.answerInvitation(POL, company.id, true)).rejects.toMatchObject(
      refusal('NOT_FOUND'),
    );
  });
});

describe('Descartada y retirada (TRA-12)', () => {
  it('no vuelve como nueva, y lo que mandó se borra', async () => {
    const { applicationId, job, company } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'descartada');
    await trabajo().applications.withdraw(MARTA, applicationId);
    expect((await trabajo().applications.list(MARTA)).applications).toEqual([]);
    expect((await trabajo().applications.applicants(LAIA, job.id)).applicants).toEqual([]);
    await expect(trabajo().applications.apply(MARTA, job.id, EMPTY)).rejects.toMatchObject(
      refusal('CONFLICT'),
    );
    expect((await trabajo().jobs.get(LAIA, job.id)).applicants).toBe(0);
    expect((await trabajo().applications.applicants(LAIA, job.id)).applicants).toEqual([]);
    expect(await noticesOf(LAIA)).toEqual([]);
    expect(await actions(company.id)).toContain('candidatura-descartada');
  });

  it('descartar con un contrato por firmar lo anula y consta', async () => {
    const { applicationId, company } = await sentShift();
    await trabajo().applications.setStatus(LAIA, applicationId, 'descartada');
    expect(await actions(company.id)).toContain('contrato-anulado');
    expect(await noticesOf(MARTA)).toEqual(['trabajo.status:descartada']);
  });
});
