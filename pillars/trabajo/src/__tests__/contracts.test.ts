import { ContractOfferSchema, LumenError } from '@lumen/contracts';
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
  identity,
  join,
  laiaCompany,
  later,
  noticesOf,
  offer,
  profile,
  signedShift,
  trabajo,
  sentShift,
} from './harness';

const actions = async (companyId: string) =>
  (await trabajo().companies.activity(LAIA, companyId)).activity.map((entry) => entry.action);
const contractOf = async (workerId = MARTA) =>
  (await trabajo().contracts.listMine(workerId)).contracts[0]!;

describe('Pago del turno: solo consta pagado si la Cartera lo confirma (TRA-27)', () => {
  it('si la respuesta se pierde, no consta pagado; al repetirlo consta, sin pagar otra vez', async () => {
    const { id, company } = await signedShift();
    later(UNTIL_SHIFT);
    bank.answerLost = true;
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toBeTruthy();
    expect((await contractOf()).paidAt).toBeNull();
    expect((await trabajo().stats.ofCompany(LAIA, company.id)).paidCents).toBe(0);
    bank.answerLost = false;
    expect((await trabajo().contracts.pay(LAIA, id)).paidAt).toBeTruthy();
    expect(bank.paid).toHaveLength(1);
    expect((await actions(company.id)).filter((a) => a === 'turno-pagado')).toHaveLength(1);
  });

  it('si el primer pago sí se hizo, la segunda persona lo ve pagado y no paga otra vez', async () => {
    const { id, company } = await signedShift();
    await join(company.id, POL, 'pol');
    later(UNTIL_SHIFT);
    bank.answerLost = true;
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toBeTruthy();
    bank.answerLost = false;
    expect((await trabajo().contracts.pay(POL, id)).paidAt).toBeTruthy();
    expect(bank.paid).toMatchObject([{ payerId: LAIA }]);
  });

  it('dos gestores a la vez mueven el dinero una sola vez', async () => {
    const { id, company } = await signedShift();
    await join(company.id, POL, 'pol');
    later(UNTIL_SHIFT);
    await Promise.allSettled([trabajo().contracts.pay(LAIA, id), trabajo().contracts.pay(POL, id)]);
    expect(bank.paid).toHaveLength(1);
    expect((await actions(company.id)).filter((a) => a === 'turno-pagado')).toHaveLength(1);
  });

  it('un «no» de la Cartera llega con su motivo', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    bank.refusal = new LumenError('INSUFFICIENT_FUNDS');
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
    });
    // Quien trabajó no tiene cuenta donde cobrar: se dice eso, no «no encontrado».
    bank.refusal = new LumenError('NOT_FOUND');
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject({
      code: 'PAYEE_UNAVAILABLE',
    });
  });
});

describe('Vida del contrato (TRA-26)', () => {
  it('la persona lo rechaza y la empresa puede enviar otro; el rechazado no se firma', async () => {
    const { id, applicationId, company } = await sentShift();
    await expect(trabajo().contracts.cancel(POL, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const refused = await trabajo().contracts.cancel(MARTA, id);
    expect(refused.cancelled?.by).toBe('trabajador');
    await trabajo().contracts.cancel(MARTA, id);
    await expect(trabajo().contracts.sign(MARTA, id)).rejects.toMatchObject({ code: 'CONFLICT' });
    const [first] = (await trabajo().companies.activity(LAIA, company.id)).activity;
    // El registro no dice quién lo rechazó: no guarda nombres de candidatos.
    expect(first).toMatchObject({ action: 'contrato-rechazado', actorName: '' });
    const second = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    await trabajo().contracts.sign(MARTA, second.id);
    // Lo vivo va antes que lo anulado.
    expect((await trabajo().contracts.listMine(MARTA)).contracts.map((c) => c.id)).toEqual([
      second.id,
      id,
    ]);
  });

  it('la empresa lo anula antes de la firma; firmado, la candidatura no se descarta', async () => {
    const { id, applicationId } = await sentShift();
    expect((await trabajo().contracts.cancel(LAIA, id)).cancelled?.by).toBe('empresa');
    const { id: next } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    await trabajo().contracts.sign(MARTA, next);
    await expect(
      trabajo().applications.setStatus(LAIA, applicationId, 'descartada'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await trabajo().applications.list(MARTA)).applications[0]).toMatchObject({
      hired: true,
      status: 'finalista',
    });
  });

  it.each([
    ['retirar la candidatura', (id: string) => trabajo().applications.withdraw(MARTA, id)],
    ['descartarla', (id: string) => trabajo().applications.setStatus(LAIA, id, 'descartada')],
  ])('%s deja sin efecto el contrato por firmar', async (_name, end) => {
    const { id, applicationId } = await sentShift();
    await end(applicationId);
    expect((await contractOf()).cancelled).toBeTruthy();
    await expect(trabajo().contracts.sign(MARTA, id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('retirarse y volver a inscribirse no abre un segundo contrato vivo', async () => {
    const { id: contractId, job, applicationId } = await sentShift();
    await trabajo().contracts.sign(MARTA, contractId);
    await env.client.query(`delete from trabajo.applications where id = $1`, [applicationId]);
    const again = await trabajo().applications.apply(MARTA, job.id, {
      coverLetter: '',
      answers: [],
    });
    await trabajo().applications.setStatus(LAIA, again.id, 'finalista');
    await expect(trabajo().contracts.offer(LAIA, again.id, OFFER)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('dos envíos a la vez crean un solo contrato, y dos firmas dejan un solo apunte', async () => {
    const { applicationId, company } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const send = () => trabajo().contracts.offer(LAIA, applicationId, OFFER);
    const [first, second] = await Promise.all([send(), send()]);
    expect(second.id).toBe(first.id);
    await expect(
      trabajo().contracts.offer(LAIA, applicationId, { ...OFFER, terms: 'Con uniforme.' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const { id } = await contractOf();
    await Promise.all([trabajo().contracts.sign(MARTA, id), trabajo().contracts.sign(MARTA, id)]);
    expect((await actions(company.id)).filter((a) => a === 'contrato-firmado')).toHaveLength(1);
  });

  it('nadie se contrata a sí mismo ni decide sobre su candidatura al entrar en el equipo', async () => {
    const { applicationId, company } = await finalist();
    await join(company.id, MARTA, 'marta');
    await expect(
      trabajo().applications.setStatus(MARTA, applicationId, 'finalista'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await expect(trabajo().contracts.offer(MARTA, applicationId, OFFER)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('quien gestiona la empresa no la valora aunque haya trabajado en ella', async () => {
    const { id, company } = await signedShift();
    await join(company.id, MARTA, 'marta');
    later(UNTIL_SHIFT);
    await expect(trabajo().contracts.rate(MARTA, id, { stars: 5 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('el turno empieza el día de la oferta; lo demás, de hoy a un año', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const start = (startsOn: string) =>
      trabajo().contracts.offer(LAIA, applicationId, { ...OFFER, startsOn });
    await expect(start('2027-01-10')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(start(SHIFT_DAY)).resolves.toMatchObject({ startsOn: SHIFT_DAY });

    const steady = await trabajo().jobs.publish(
      LAIA,
      (await trabajo().companies.mine(LAIA))[0]!.id,
      offer({ questions: [] }),
    );
    const { id } = await trabajo().applications.apply(MARTA, steady.id, {
      coverLetter: '',
      answers: [],
    });
    await trabajo().applications.setStatus(LAIA, id, 'finalista');
    const begin = (startsOn: string) =>
      trabajo().contracts.offer(LAIA, id, { startsOn, hours: null, terms: '' });
    for (const day of ['2026-12-20', '2027-12-23', '2062-01-01']) {
      await expect(begin(day)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    await expect(begin('2026-12-21')).resolves.toBeTruthy();
  });

  it('las condiciones añadidas pasan el mismo filtro que la oferta', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const terms = 'Antes de empezar envíanos una foto de tu DNI y tu IBAN.';
    await expect(
      trabajo().contracts.offer(LAIA, applicationId, { ...OFFER, terms }),
    ).rejects.toMatchObject({ code: 'CONTENT_REJECTED' });
    const parsed = ContractOfferSchema.parse({ ...OFFER, terms: ' \u200B ' });
    expect(parsed.terms).toBe('');
  });

  it('un empleado ve lo suyo, pero no toca contratos: para él no existen', async () => {
    const { id, company } = await sentShift();
    await join(company.id, POL, 'pol', 'empleado');
    await expect(trabajo().contracts.cancel(POL, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(trabajo().contracts.ofCompany(POL, company.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('sin passkey se dice que falta la passkey, no que el contrato no existe (EMP-09)', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    identity.withoutPasskey.add(LAIA);
    await expect(trabajo().contracts.rate(LAIA, id, { stars: 5 })).rejects.toMatchObject({
      code: 'PASSKEY_REQUIRED',
    });
  });
});

describe('Baja de la cuenta con contratos (NUC-14)', () => {
  it('quien responde de una empresa paga antes los turnos firmados', async () => {
    const { id, company } = await signedShift();
    // Uno que aún no ha llegado no la frena: se anula al irse.
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
    later(UNTIL_SHIFT);
    await expect(trabajo().assertSettled(LAIA)).rejects.toMatchObject({ code: 'SHIFTS_UNPAID' });
    // Ni uno que no puede pagar porque quien lo hizo no tiene cuenta.
    bank.without.add(MARTA);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
    bank.without.clear();
    await expect(trabajo().assertSettled(MARTA)).resolves.toBeUndefined();
    // Con otra persona que la gestiona tampoco: no hereda ni recibe una deuda que no es suya.
    await join(company.id, POL, 'pol');
    await expect(trabajo().assertSettled(LAIA)).rejects.toMatchObject({ code: 'SHIFTS_UNPAID' });
    await expect(trabajo().companies.offer(LAIA, company.id, POL)).rejects.toMatchObject({
      code: 'SHIFTS_UNPAID',
    });
    await trabajo().contracts.pay(LAIA, id);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
  });

  it('la baja de quien trabaja no deja a la empresa sin poder irse, ni su nombre ni sus comentarios', async () => {
    const { id, company } = await signedShift();
    later(UNTIL_SHIFT);
    await trabajo().contracts.rate(LAIA, id, { stars: 4 });
    // Los comentarios ya no se piden, pero los de antes siguen siendo suyos.
    await env.client.query(`update trabajo.ratings set comment = 'Muy puntual'`);
    expect((await trabajo().exportAccount(MARTA))?.ratings).toMatchObject([
      { by: 'empresa', stars: 4, comment: 'Muy puntual' },
    ]);
    await trabajo().purgeAccount(MARTA);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
    const [left] = (await trabajo().contracts.ofCompany(LAIA, company.id)).contracts;
    expect(left).toMatchObject({ workerName: '', workerSignedAt: expect.any(String) });
    const { rows } = await env.client.query(`select comment, stars from trabajo.ratings`);
    expect(rows).toEqual([{ comment: '', stars: 4 }]);
  });

  it('sin nadie que la gestione, la empresa se cierra del todo; un empleado no la hereda', async () => {
    const { applicationId, company, job } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    await trabajo().companies.setRestaurant(LAIA, company.id, job.id);
    await join(company.id, POL, 'pol', 'empleado');
    await trabajo().purgeAccount(LAIA);
    expect(await trabajo().companies.role(POL, company.id)).toBe('empleado');
    expect((await trabajo().jobs.get(MARTA, job.id)).open).toBe(false);
    expect((await contractOf()).cancelled?.by).toBe('empresa');
    expect((await trabajo().companies.mine(POL))[0]!.restaurantId).toBeNull();
  });

  it('la herencia queda en el registro y borra los nombres de quien se fue', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    await join(company.id, MARTA, 'marta', 'empleado');
    await trabajo().purgeAccount(MARTA);
    await trabajo().purgeAccount(LAIA);
    const log = (await trabajo().companies.activity(POL, company.id)).activity;
    expect(log[0]).toMatchObject({ action: 'propiedad-heredada', subject: 'pol', actorName: '' });
    expect(JSON.stringify(log)).not.toMatch(/marta|Laia Soler/);
  });
});

describe('Avisos del centro (TRV-04)', () => {
  const notices = async (accountId: string) =>
    (await trabajo().center.notices!({ accountId, sessionId: 's' })).map(
      ({ kind, ref, detail, others }) => ({ kind, ref, detail, others }),
    );

  it('avisa a la empresa de candidatos y firmas, y a la persona de su contrato e invitaciones', async () => {
    const { applicationId, company, job } = await finalist();
    expect(await notices(LAIA)).toEqual([
      { kind: 'trabajo.applicants', ref: job.id, detail: null, others: 0 },
    ]);
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    expect(await notices(MARTA)).toContainEqual({
      kind: 'trabajo.contract',
      ref: id,
      detail: null,
      others: 0,
    });
    await trabajo().contracts.sign(MARTA, id);
    expect((await notices(MARTA)).map((n) => n.kind)).toEqual([]);
    expect(await notices(LAIA)).toEqual([
      { kind: 'trabajo.signed', ref: company.id, detail: 'firmado', others: 0 },
    ]);
    identity.usernames.set('pol', POL);
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    await trabajo().companies.addMember(LAIA, company.id, { username: 'pol', role: 'gestor' });
    expect(await notices(POL)).toEqual([
      { kind: 'trabajo.invite', ref: company.id, detail: null, others: 0 },
    ]);
    later(8 * DAY);
    expect([...(await notices(LAIA)), ...(await notices(MARTA))]).toEqual([]);
    // Una invitación sin contestar no caduca a la semana.
    expect(await notices(POL)).toHaveLength(1);
  });

  it('dice a la empresa que el contrato se ha rechazado', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    await trabajo().contracts.cancel(MARTA, id);
    expect(await notices(LAIA)).toMatchObject([{ kind: 'trabajo.signed', detail: 'rechazado' }]);
  });
});

describe('Horas trabajadas distintas de las firmadas (TRA-27)', () => {
  it('se pagan las que acuerdan las dos partes, y sin acuerdo pendiente', async () => {
    const { id } = await signedShift();
    const agree = (who: string, hours: number) => trabajo().contracts.agreeHours(who, id, hours);
    const conflict = { code: 'CONFLICT' };
    // Antes del turno no hay horas trabajadas de las que hablar.
    await expect(agree(MARTA, 6)).rejects.toMatchObject(conflict);
    later(UNTIL_SHIFT);
    const { hours, payCents } = await agree(LAIA, OFFER.hours!);
    expect(hours).toBe(OFFER.hours);
    expect(await agree(MARTA, 8)).toMatchObject({ askedHours: { hours: 8, by: 'trabajador' } });
    expect(await noticesOf(LAIA)).toContain('trabajo.signed:horas');
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject(conflict);
    // La empresa contesta con otras; repetir las propias no las da por buenas.
    expect(await agree(LAIA, 7)).toMatchObject({ askedHours: { hours: 7, by: 'empresa' } });
    expect(await agree(LAIA, 7)).not.toHaveProperty('workedHours');
    expect(await noticesOf(MARTA)).toContain('trabajo.voided:horas');
    // Decir las firmadas la descarta, y vuelve a poder pagarse.
    expect(await agree(MARTA, OFFER.hours!)).not.toHaveProperty('askedHours');
    await agree(LAIA, 7);
    expect(await agree(MARTA, 7)).toMatchObject({ workedHours: 7, totalCents: 7 * payCents });
    await expect(agree(POL, 9)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await trabajo().contracts.pay(LAIA, id)).toMatchObject({ totalCents: 7 * payCents });
    expect(bank.paid.at(-1)).toMatchObject({ amountCents: 7 * payCents });
    await expect(agree(MARTA, 8)).rejects.toMatchObject(conflict);
  });
});
