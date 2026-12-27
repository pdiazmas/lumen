import type { JobCreate } from '@lumen/contracts';
import { asksForbidden } from '../fraud';
import {
  DAY,
  HOUR,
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
  job,
  join,
  laiaCompany,
  later,
  offer,
  profile,
  sentShift,
  signedShift,
  trabajo,
  search,
} from './harness';

/** Del 21-12 a las 13:00 a las 00:30 del día siguiente en Madrid: en UTC aún es la víspera. */
const PAST_MIDNIGHT = 11.5 * HOUR;
const EMPTY = { coverLetter: '', answers: [] };
/** Marta, finalista de una oferta fija de Laia. */
const steadyFinalist = async () => {
  const company = await laiaCompany();
  const { id: jobId } = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
  await trabajo().profiles.save(MARTA, profile());
  const { id } = await trabajo().applications.apply(MARTA, jobId, EMPTY);
  await trabajo().applications.setStatus(LAIA, id, 'finalista');
  return { company, applicationId: id };
};
describe('Pago del turno: lo que otra regla tapaba (TRA-27)', () => {
  it('sin firmar no se paga ni siquiera el día del turno', async () => {
    const { id } = await sentShift();
    later(UNTIL_SHIFT);
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(bank.paid).toEqual([]);
  });

  it('el día del turno empieza a medianoche en Madrid, no en UTC', async () => {
    const { id } = await signedShift();
    later(18 * DAY + PAST_MIDNIGHT - HOUR);
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(trabajo().contracts.rate(MARTA, id, { stars: 5 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    later(HOUR);
    expect(env.clock.now().toISOString().slice(0, 10)).toBe('2027-01-08');
    expect((await trabajo().contracts.pay(LAIA, id)).paidAt).toBeTruthy();
    expect((await trabajo().contracts.rate(MARTA, id, { stars: 5 })).myRating).toBe(5);
  });

  it('dos toques a la vez dejan un solo apunte en el registro', async () => {
    const { id, company } = await signedShift();
    later(UNTIL_SHIFT);
    await Promise.all([trabajo().contracts.pay(LAIA, id), trabajo().contracts.pay(LAIA, id)]);
    const log = (await trabajo().companies.activity(LAIA, company.id)).activity;
    expect(log.filter((entry) => entry.action === 'turno-pagado')).toHaveLength(1);
  });

  it('con Banco apagado se dice', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    trabajo().ctx.wallet = undefined;
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject({
      code: 'PILLAR_DISABLED',
    });
  });
});

describe('Enviar el contrato: carreras, bloqueos y fechas (TRA-26)', () => {
  it('si la persona se retira mientras se envía, no queda un contrato sin candidatura', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    // La última consulta antes de guardar: es cuando Marta se retira.
    identity.isBlockedBetween = async () => {
      await trabajo().applications.withdraw(MARTA, applicationId);
      return false;
    };
    await expect(trabajo().contracts.offer(LAIA, applicationId, OFFER)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await trabajo().contracts.listMine(MARTA)).contracts).toEqual([]);
  });

  it('con bloqueo entre las dos personas no se envía contrato (SEG-43)', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    identity.blocked.add(`${MARTA}|${LAIA}`);
    await expect(trabajo().contracts.offer(LAIA, applicationId, OFFER)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('un contrato fijo empieza de hoy, el de Madrid, a justo un año', async () => {
    const { applicationId } = await steadyFinalist();
    const begin = (startsOn: string) =>
      trabajo().contracts.offer(LAIA, applicationId, { startsOn, hours: null, terms: '' });
    const { id } = await begin('2027-12-22');
    await trabajo().contracts.cancel(LAIA, id);
    later(PAST_MIDNIGHT);
    expect(env.clock.now().toISOString().slice(0, 10)).toBe('2026-12-21');
    await expect(begin('2026-12-21')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(begin('2026-12-22')).resolves.toBeTruthy();
  });
});

describe('Candidaturas: dos personas a la vez (TRA-12, TRA-15, TRA-20)', () => {
  it('quien decide sobre un estado que ya ha cambiado recibe un conflicto y no lo pisa', async () => {
    const { applicationId, company } = await finalist();
    await join(company.id, POL, 'pol');
    // Laia ya ha leído la candidatura; antes de que la mueva, Pol la descarta.
    let first = true;
    identity.hasPasskey = async () => {
      if (first) {
        first = false;
        await trabajo().applications.setStatus(POL, applicationId, 'descartada');
      }
      return true;
    };
    await expect(
      trabajo().applications.setStatus(LAIA, applicationId, 'finalista'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await trabajo().applications.list(MARTA)).applications[0]!.status).toBe('descartada');
  });

  it('solo la primera decisión cuenta para el tiempo de respuesta', async () => {
    const { applicationId, job: shift } = await finalist();
    later(2 * HOUR);
    await trabajo().applications.setStatus(LAIA, applicationId, 'en-proceso');
    later(100 * HOUR);
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await trabajo().profiles.save(POL, profile());
    const { id } = await trabajo().applications.apply(POL, shift.id, EMPTY);
    later(2 * HOUR);
    await trabajo().applications.setStatus(LAIA, id, 'en-proceso');
    expect((await trabajo().companies.mine(LAIA))[0]!.responseHours).toBe(2);
  });

  it('no se guardan respuestas a preguntas que la oferta no hace', async () => {
    await trabajo().profiles.save(MARTA, profile());
    const { id } = await job('Mozo o moza de almacén');
    const answers = [{ questionId: id, answer: 'Sí' }];
    await expect(
      trabajo().applications.apply(MARTA, id, { coverLetter: '', answers }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('una finalista vuelve a «en proceso» si no tiene contrato, y abrir la lista no la mueve', async () => {
    const { applicationId, job: shift } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await trabajo().applications.setStatus(LAIA, applicationId, 'en-proceso');
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    await expect(
      trabajo().applications.setStatus(LAIA, applicationId, 'en-proceso'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await trabajo().applications.applicants(LAIA, shift.id);
    expect((await trabajo().applications.list(MARTA)).applications[0]!.status).toBe('finalista');
  });
});

describe('Publicar y buscar (TRA-05, TRA-33, TRA-36)', () => {
  const shift = (shiftDate: string, minCents: number): JobCreate =>
    offer({
      contract: 'turno',
      schedule: 'horas',
      shiftDate,
      questions: [],
      salary: { minCents, maxCents: 1300, period: 'hora', agreement: 'Hostelería' },
    });

  it('un turno respeta el mínimo por hora del año en que se trabaja, aunque se publique antes', async () => {
    const company = await laiaCompany();
    const publish = (day: string, cents: number) =>
      trabajo().jobs.publish(LAIA, company.id, shift(day, cents));
    await expect(publish('2026-12-31', 300)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    // 7,40 € llegan al mínimo de 2026 y no al de 2027.
    await expect(publish('2026-12-31', 740)).resolves.toBeTruthy();
    await expect(publish('2027-01-01', 740)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('«%» y «_» se buscan tal cual', async () => {
    for (const q of ['%', '_', 'c%r']) expect(await search(MARTA, { q })).toEqual([]);
  });

  it.each([
    '¿Qué religión practicas?',
    '¿Cuál es tu orientación sexual?',
    '¿A quién votas?',
    '¿Tienes alguna enfermedad?',
    '¿Has estado de baja médica?',
    '¿Estás afiliada a un sindicato?',
  ])('no deja preguntar «%s»', (text) => expect(asksForbidden(text)).toBe(true));
});

describe('Quién manda en la empresa (EMP-01, EMP-09, SEG-36)', () => {
  const invite = async (companyId: string, role: 'gestor' | 'empleado' = 'gestor') => {
    identity.usernames.set('pol', POL);
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    await trabajo().companies.addMember(LAIA, companyId, { username: 'pol', role });
  };

  it('sin passkey no se invita, ni se quita, ni se enlaza un restaurante', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    identity.withoutPasskey.add(LAIA);
    const attempts: (() => Promise<unknown>)[] = [
      () => trabajo().companies.addMember(LAIA, company.id, { username: 'pol', role: 'gestor' }),
      () => trabajo().companies.removeMember(LAIA, company.id, POL),
      () => trabajo().companies.setRestaurant(LAIA, company.id, null),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({ code: 'PASSKEY_REQUIRED' });
    }
  });

  it('un gestor no enlaza la empresa con un restaurante', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    await expect(trabajo().companies.setRestaurant(POL, company.id, POL)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('«rechazar» no saca del equipo a quien ya está dentro, tampoco a la dueña', async () => {
    const company = await laiaCompany();
    await expect(
      trabajo().companies.answerInvitation(LAIA, company.id, false),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await trabajo().companies.role(LAIA, company.id)).toBe('propietario');
  });

  it('veinte personas en el equipo como mucho', async () => {
    const company = await laiaCompany();
    await env.client.query(
      `insert into trabajo.members (company_id, account_id, role)
       select $1, ('01900000-0000-7000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, 'empleado'
       from generate_series(1, 19) n`,
      [company.id],
    );
    await expect(invite(company.id)).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
  });

  it('quien solo está invitado no hereda, y la invitación se va con la empresa', async () => {
    const company = await laiaCompany();
    await invite(company.id);
    await trabajo().purgeAccount(LAIA);
    expect(await trabajo().companies.mine(POL)).toEqual([]);
    expect(await trabajo().companies.invitations(POL)).toEqual([]);
  });

  it('la baja de un gestor no cambia nada de la empresa', async () => {
    const { company, job: shift } = await finalist();
    await join(company.id, POL, 'pol');
    await trabajo().purgeAccount(POL);
    expect(await trabajo().companies.role(LAIA, company.id)).toBe('propietario');
    expect((await trabajo().jobs.get(LAIA, shift.id)).open).toBe(true);
    const log = (await trabajo().companies.activity(LAIA, company.id)).activity;
    expect(log.map((entry) => entry.action)).not.toContain('propiedad-heredada');
  });

  it('avisa de candidatos solo a quien gestiona: ni a un empleado ni a quien está invitado', async () => {
    const { company } = await finalist();
    const kinds = async () =>
      (await trabajo().center.notices!({ accountId: POL, sessionId: 's' })).map((n) => n.kind);
    await invite(company.id);
    expect(await kinds()).toEqual(['trabajo.invite']);
    await trabajo().companies.removeMember(LAIA, company.id, POL);
    await join(company.id, POL, 'pol', 'empleado');
    expect(await kinds()).toEqual([]);
  });

  it('no avisa a la empresa de lo que anula ella, ni a nadie de su propia firma', async () => {
    const { id, applicationId, company } = await sentShift();
    const kinds = async (accountId: string) =>
      (await trabajo().center.notices!({ accountId, sessionId: 's' })).map((n) => n.kind);
    await trabajo().contracts.cancel(LAIA, id);
    expect(await kinds(LAIA)).toEqual([]);
    const { id: next } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    await trabajo().contracts.sign(MARTA, next);
    await join(company.id, MARTA, 'marta');
    expect(await kinds(MARTA)).toEqual(['trabajo.status']);
    expect(await kinds(LAIA)).toEqual(['trabajo.signed']);
  });
});

describe('Baja de la cuenta: qué la frena y qué no (NUC-14)', () => {
  it('un contrato fijo firmado o un turno sin firmar no la frenan', async () => {
    const { applicationId, company } = await steadyFinalist();
    const steady = { startsOn: '2027-01-04', hours: null, terms: '' };
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, steady);
    await trabajo().contracts.sign(MARTA, id);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();

    const shift = await trabajo().jobs.publish(
      LAIA,
      company.id,
      offer({
        contract: 'turno',
        schedule: 'horas',
        shiftDate: SHIFT_DAY,
        questions: [],
        salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
      }),
    );
    const sent = await trabajo().applications.apply(MARTA, shift.id, EMPTY);
    await trabajo().applications.setStatus(LAIA, sent.id, 'finalista');
    await trabajo().contracts.offer(LAIA, sent.id, OFFER);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
  });

  it.each(['empleado', 'invitado'] as const)(
    'con un turno por pagar, tener un %s no basta para irse',
    async (who) => {
      const { company } = await signedShift();
      if (who === 'empleado') await join(company.id, POL, 'pol', 'empleado');
      else {
        identity.usernames.set('pol', POL);
        await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
        await trabajo().companies.addMember(LAIA, company.id, { username: 'pol', role: 'gestor' });
      }
      later(UNTIL_SHIFT);
      await expect(trabajo().assertSettled(LAIA)).rejects.toMatchObject({ code: 'SHIFTS_UNPAID' });
    },
  );

  it('lo que Marta tenía por firmar deja de estar pendiente para la empresa', async () => {
    const { company } = await sentShift();
    await trabajo().purgeAccount(MARTA);
    const [left] = (await trabajo().contracts.ofCompany(LAIA, company.id)).contracts;
    expect(left!.cancelled?.by).toBe('trabajador');
  });

  it('no queda la cuenta de quien firmó por la empresa', async () => {
    const { company } = await signedShift();
    await join(company.id, POL, 'pol');
    await trabajo().purgeAccount(LAIA);
    const { rows } = await env.client.query(`select company_signed_by from trabajo.contracts`);
    expect(rows).toEqual([{ company_signed_by: null }]);
  });
});
