/** Lo que alguien intentaría para saltarse las reglas, o lo que pasa si dos cosas coinciden (D-241). */
import { LumenError } from '@lumen/contracts';
import {
  DAY,
  LAIA,
  MARTA,
  OFFER,
  POL,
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
  sentShift,
  signedShift,
  trabajo,
} from './harness';

const refusal = (code: string) => ({ code });
const EMPTY = { coverLetter: '', answers: [] };
const steady = (change: Parameters<typeof offer>[0] = {}) => offer({ questions: [], ...change });
const log = async (companyId: string) =>
  (await trabajo().companies.activity(LAIA, companyId)).activity;
const REPORTERS = [1, 2, 3, 4, 5, 6].map((n) => `01900000-0000-7000-8000-00000000010${n}`);
const report = (jobId: string, who: number) =>
  trabajo().moderation.report(REPORTERS[who]!, jobId, { reason: 'falsa' });

describe('Pagar y dejar sin efecto a la vez (TRA-27)', () => {
  const askedShift = async () => {
    const found = await signedShift();
    later(UNTIL_SHIFT);
    await trabajo().contracts.cancel(LAIA, found.id);
    return found;
  };

  it('mientras se paga no se anula', async () => {
    const { id } = await askedShift();
    bank.meanwhile = () =>
      expect(trabajo().contracts.cancel(MARTA, id)).rejects.toMatchObject(refusal('CONFLICT'));
    const paid = await trabajo().contracts.pay(LAIA, id);
    expect(paid.paidAt).not.toBeNull();
    expect(paid.cancelled).toBeUndefined();
    expect.assertions(3);
  });

  it('si la Cartera dice que no, se puede anular; si no contesta, no', async () => {
    const { id, company } = await askedShift();
    bank.answerLost = true;
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toThrow('Conexión cortada');
    await expect(trabajo().contracts.cancel(MARTA, id)).rejects.toMatchObject(refusal('CONFLICT'));
    bank.answerLost = false;
    bank.refusal = new LumenError('INSUFFICIENT_FUNDS');
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject(
      refusal('INSUFFICIENT_FUNDS'),
    );
    const done = await trabajo().contracts.cancel(MARTA, id);
    expect(done).toMatchObject({ cancelled: {}, releaseAskedAt: expect.any(String) });
    // Aceptar lo que pidió la empresa no es renunciar.
    expect((await log(company.id))[0]!.action).toBe('anulacion-aceptada');
    expect(await noticesOf(LAIA)).toEqual(['trabajo.signed:acordado']);
  });

  it('a quien paga sin cuenta se le dice que es la suya', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    bank.without.add(LAIA);
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toMatchObject(
      refusal('PAYER_UNAVAILABLE'),
    );
    expect(bank.paid).toEqual([]);
  });
});

describe('Una empresa que nadie ve no cierra tratos (EMP-01)', () => {
  it('ni envía contratos, ni se los firman, ni corrige ofertas', async () => {
    const { applicationId, id, job, company } = await sentShift();
    await join(company.id, POL, 'pol');
    identity.restricted.add(LAIA);
    await expect(trabajo().contracts.sign(MARTA, id)).rejects.toMatchObject(refusal('JOB_CLOSED'));
    await trabajo().contracts.cancel(POL, id);
    await expect(trabajo().contracts.offer(POL, applicationId, OFFER)).rejects.toMatchObject(
      refusal('COMPANY_UNSEEN'),
    );
    await expect(trabajo().jobs.update(POL, job.id, steady())).rejects.toMatchObject(
      refusal('COMPANY_UNSEEN'),
    );
  });

  it('no se traspasa a quien no puede atenderla', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    identity.inactive.add(POL);
    await expect(trabajo().companies.transfer(LAIA, company.id, POL)).rejects.toMatchObject(
      refusal('CONFLICT'),
    );
  });
});

describe('Nombres de empresa (TRA-22)', () => {
  const create = (name: string) =>
    trabajo().companies.create(LAIA, {
      name,
      sector: 'hosteleria',
      city: 'Lleida',
      description: '',
    });

  it('no copia el de una verificada cambiando un signo, ni dice que lo está', async () => {
    await trabajo().profiles.save(LAIA, profile({ name: 'Laia' }));
    const { rows } = await env.client.query<{ name: string }>(
      'select name from trabajo.companies where verified limit 1',
    );
    const real = rows[0]!.name;
    for (const name of [
      `${real}.`,
      `${real} S.L.`,
      `${real} SLU`,
      real.replaceAll(' ', '-'),
      real.replaceAll(' ', ''),
      real.replace('a', '4'),
      `${real} ✓`,
      'Bar verificado',
      'LUM3N Soporte',
      'LUMENapp',
    ]) {
      await expect(create(name)).rejects.toMatchObject(refusal('CONTENT_REJECTED'));
    }
    // Una letra de más sí es otro nombre, y llevar cifras no es disfrazarse.
    await expect(create('Bar 1984')).resolves.toBeTruthy();
    await expect(create('Il·lumenia')).resolves.toBeTruthy();
  });

  it('cambiarlo no cambia los contratos ya enviados, y consta cómo se llamaba', async () => {
    const { company } = await signedShift();
    const { sector, city, description } = company;
    const rename = () =>
      trabajo().companies.update(LAIA, company.id, { name: 'Otra', sector, city, description });
    await rename();
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]!.companyName).toBe(
      'Taverna Laia',
    );
    expect((await log(company.id))[0]!.subject).toBe('Taverna Laia → Otra');
    // Guardar lo mismo no deja otro apunte.
    const before = (await log(company.id)).length;
    await rename();
    expect(await log(company.id)).toHaveLength(before);
  });
});

describe('Corregir una oferta (TRA-16)', () => {
  it('dice qué ha cambiado y no apunta lo que no cambia', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, steady());
    await trabajo().jobs.update(LAIA, id, steady());
    expect((await log(company.id))[0]!.action).toBe('oferta-publicada');
    await trabajo().jobs.update(
      LAIA,
      id,
      steady({ province: 'girona', skills: ['cocina', 'plancha'] }),
    );
    expect((await log(company.id))[0]).toMatchObject({ changed: ['descripcion', 'provincia'] });
  });

  it.each([
    ['la provincia', { province: 'barcelona' }],
    ['el sector', { category: 'comercio' }],
    ['la jornada', { schedule: 'parcial' }],
    ['el convenio', { salary: { ...offer().salary, agreement: 'Otro convenio' } }],
  ] as const)('con gente inscrita no cambia %s', async (_what, change) => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, steady());
    await trabajo().profiles.save(MARTA, profile());
    await trabajo().applications.apply(MARTA, id, EMPTY);
    await expect(trabajo().jobs.update(LAIA, id, steady(change))).rejects.toMatchObject(
      refusal('JOB_HAS_APPLICANTS'),
    );
  });

  it('revisada por LUMEN, tras corregirla hacen falta denuncias nuevas para retirarla', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, steady());
    for (const who of [0, 1, 2]) await report(id, who);
    await trabajo().moderation.restore('oferta', id);
    await trabajo().jobs.update(LAIA, id, steady({ title: 'Cocinera' }));
    await report(id, 0);
    await report(id, 1);
    expect((await trabajo().jobs.get(MARTA, id)).open).toBe(true);
    // Quien ya la denunció no vuelve a contar: hacen falta tres personas nuevas.
    for (const who of [3, 4]) await report(id, who);
    expect((await trabajo().jobs.get(MARTA, id)).open).toBe(true);
    await report(id, 5);
    expect((await trabajo().jobs.get(LAIA, id)).underReview).toBe(true);
  });

  it('la que se retiró no se publica otra vez igual', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, steady());
    for (const who of [0, 1, 2]) await report(id, who);
    later(DAY);
    await expect(trabajo().jobs.publish(LAIA, company.id, steady())).rejects.toMatchObject(
      refusal('CONTENT_REJECTED'),
    );
  });
});

describe('Registro e invitaciones (EMP-08, SEG-36)', () => {
  it('se lee entero, por páginas', async () => {
    const { job, company } = await finalist();
    for (let i = 0; i < 101; i += 1) {
      await trabajo().companies.records.add(
        company.id,
        LAIA,
        'oferta-editada',
        `${job.title} ${i}`,
      );
    }
    const first = await trabajo().companies.activity(LAIA, company.id);
    expect(first.activity).toHaveLength(100);
    const rest = await trabajo().companies.activity(LAIA, company.id, first.next);
    expect(rest.next).toBeUndefined();
    expect(rest.activity.at(-1)!.action).toBe('empresa-creada');
    expect(new Set([...first.activity, ...rest.activity].map((entry) => entry.id)).size).toBe(
      first.activity.length + rest.activity.length,
    );
  });

  it('cancelar una invitación borra a quién era, y no sirve para insistir', async () => {
    const company = await laiaCompany();
    identity.usernames.set('pol', POL);
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    const invite = () =>
      trabajo().companies.addMember(LAIA, company.id, { username: 'pol', role: 'gestor' });
    for (let i = 0; i < 3; i += 1) {
      await invite();
      await trabajo().companies.removeMember(LAIA, company.id, POL);
    }
    expect((await log(company.id)).map((entry) => entry.subject).join('')).not.toContain('pol');
    await expect(invite()).rejects.toMatchObject(refusal('CONFLICT'));
    later(DAY + 1);
    await expect(invite()).resolves.toBeUndefined();
  });

  it('rechazar no borra que antes sí formó parte', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    await trabajo().companies.removeMember(LAIA, company.id, POL);
    await trabajo().companies.addMember(LAIA, company.id, { username: 'pol', role: 'gestor' });
    await trabajo().companies.answerInvitation(POL, company.id, false);
    const entries = await log(company.id);
    const subject = (action: string) => entries.find((entry) => entry.action === action)?.subject;
    expect(subject('miembro-anadido')).toBe('pol');
    expect(subject('miembro-quitado')).toBe('pol');
    expect(subject('miembro-invitado')).toBe('');
  });
});
