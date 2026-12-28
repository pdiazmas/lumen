/** El paso del tiempo: noches largas, cambios de hora y de año, y lo que nadie renueva (D-245). */
import { shiftEnd, shiftLastDay, type JobCreate } from '@lumen/contracts';
import {
  DAY,
  LAIA,
  MARTA,
  POL,
  env,
  laiaCompany,
  later,
  noticesOf,
  offer,
  profile,
  search,
  trabajo,
} from './harness';

const EMPTY = { coverLetter: '', answers: [] };
const goTo = (when: string) => {
  env.clock.offsetMs = Date.parse(when) - env.clock.base;
};
const shift = (day: string, startsAt: string, hours: number): JobCreate =>
  offer({
    title: `Turno ${day} ${startsAt}`,
    contract: 'turno',
    schedule: 'horas',
    questions: [],
    shiftDate: day,
    shiftPlan: { startsAt, hours, place: '' },
    salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
  });
const fixed = (cents: number): JobCreate =>
  offer({
    contract: 'indefinido',
    questions: [],
    salary: { minCents: cents, maxCents: cents, period: 'anual', agreement: 'Hostelería' },
  });
/** Marta, finalista de una oferta nueva de esa empresa. */
async function chosen(companyId: string, input: JobCreate) {
  const job = await trabajo().jobs.publish(LAIA, companyId, input);
  await trabajo().profiles.save(MARTA, profile());
  const { id } = await trabajo().applications.apply(MARTA, job.id, EMPTY);
  await trabajo().applications.setStatus(LAIA, id, 'finalista');
  return { job, applicationId: id };
}
async function contracted(companyId: string, day: string, startsAt: string, hours: number) {
  const { applicationId } = await chosen(companyId, shift(day, startsAt, hours));
  const { id } = await trabajo().contracts.offer(LAIA, applicationId, {
    startsOn: day,
    hours,
    terms: '',
  });
  return id;
}

describe('Las noches del cambio de hora', () => {
  it('se sale a la hora de verdad', () => {
    const night = { startsAt: '22:00', hours: 8 };
    expect(shiftEnd('2027-03-27', night)).toBe('07:00');
    expect(shiftEnd('2027-10-30', night)).toBe('05:00');
    expect(shiftEnd('2027-01-10', night)).toBe('06:00');
    expect(shiftLastDay('2027-01-10', night)).toBe('2027-01-11');
    expect(shiftLastDay('2027-01-10', { startsAt: '16:00', hours: 8 })).toBe('2027-01-10');
  });

  it('dos turnos que se pisan una hora en marzo no se firman; en octubre no se pisan', async () => {
    const { id: company } = await laiaCompany();
    goTo('2027-03-20T10:00:00Z');
    await trabajo().contracts.sign(MARTA, await contracted(company, '2027-03-27', '22:00', 8));
    await expect(
      trabajo().contracts.sign(MARTA, await contracted(company, '2027-03-28', '06:00', 4)),
    ).rejects.toMatchObject({ code: 'SHIFT_OVERLAP' });
    goTo('2027-10-20T10:00:00Z');
    await trabajo().contracts.sign(MARTA, await contracted(company, '2027-10-30', '22:00', 8));
    const morning = await contracted(company, '2027-10-31', '05:00', 4);
    expect((await trabajo().contracts.sign(MARTA, morning)).workerSignedAt).not.toBeNull();
  });
});

describe('Un turno que ya ha acabado', () => {
  it('ni se publica, ni se busca, ni se firma ese mismo día', async () => {
    const { id: company } = await laiaCompany();
    goTo('2027-01-08T10:00:00Z');
    const sent = await contracted(company, '2027-01-09', '08:00', 4);
    // Empezado aún vale: se regulariza sobre la marcha.
    goTo('2027-01-09T10:00:00Z');
    expect(await search(POL, { company })).toHaveLength(1);
    goTo('2027-01-09T21:30:00Z');
    expect(await search(POL, { company })).toEqual([]);
    await expect(trabajo().contracts.sign(MARTA, sent)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      trabajo().jobs.publish(LAIA, company, shift('2027-01-09', '08:00', 4)),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('el de noche no consta sin pagar mientras se trabaja', async () => {
    const { id: company } = await laiaCompany();
    goTo('2027-01-10T10:00:00Z');
    await trabajo().contracts.sign(MARTA, await contracted(company, '2027-01-10', '22:00', 8));
    goTo('2027-01-10T23:05:00Z');
    expect(await noticesOf(LAIA)).not.toContainEqual(expect.stringMatching(/^trabajo.owed/));
    goTo('2027-01-11T23:05:00Z');
    expect(await noticesOf(LAIA)).toContainEqual(expect.stringMatching(/^trabajo.owed/));
  });
});

describe('Puestos que se quedan atrás', () => {
  it('a los noventa días sin renovar deja de verse; reabrirlo lo renueva', async () => {
    const { id: company } = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company, fixed(2_400_000));
    const mine = async () => (await trabajo().jobs.ofCompany(LAIA, company)).jobs[0]!;
    expect((await mine()).expiresOn).toBeUndefined();
    later(80 * DAY);
    expect(await mine()).toMatchObject({ open: true, expiresOn: '2027-03-21' });
    later(11 * DAY);
    expect(await search(MARTA, { company })).toEqual([]);
    expect(await mine()).toMatchObject({ open: false, stale: true });
    await trabajo().jobs.reopen(LAIA, id);
    expect(await search(MARTA, { company })).toHaveLength(1);
    later(89 * DAY);
    expect(await search(MARTA, { company })).toHaveLength(1);
  });

  it('por debajo del mínimo del año nuevo no se ve hasta subirlo, y se puede subir', async () => {
    const { id: company } = await laiaCompany();
    const { job, applicationId } = await chosen(company, fixed(1_709_400));
    goTo('2027-01-04T10:00:00Z');
    expect(await search(POL, { company })).toEqual([]);
    expect(await trabajo().jobs.get(LAIA, job.id)).toMatchObject({
      open: false,
      belowMinimum: true,
    });
    const send = () =>
      trabajo().contracts.offer(LAIA, applicationId, {
        startsOn: '2027-01-07',
        hours: null,
        terms: '',
      });
    await expect(send()).rejects.toMatchObject({ code: 'SALARY_BELOW_MINIMUM' });
    await trabajo().jobs.close(LAIA, job.id);
    await trabajo().jobs.update(LAIA, job.id, fixed(1_900_000));
    expect((await send()).payCents).toBe(1_900_000);
  });
});

describe('Mucha historia', () => {
  it('lo vivo va delante de lo contratado y de un turno que ya pasó', async () => {
    const { id: company } = await laiaCompany();
    const old = await chosen(company, shift('2027-01-05', '10:00', 4));
    await trabajo().contracts.sign(MARTA, await contracted(company, '2027-01-06', '10:00', 4));
    goTo('2027-01-08T10:00:00Z');
    const { id: live } = await trabajo().jobs.publish(LAIA, company, fixed(2_400_000));
    await trabajo().applications.apply(MARTA, live, EMPTY);
    const { applications } = await trabajo().applications.list(MARTA);
    expect(applications.map(({ job, hired }) => [job.id === live, hired])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
    expect(applications[1]!.id).toBe(old.applicationId);
  });

  it('las candidaturas de turnos pasados no cuentan como nuevas', async () => {
    const { id: company } = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company, shift('2027-01-05', '10:00', 4));
    await trabajo().profiles.save(MARTA, profile());
    await trabajo().applications.apply(MARTA, job.id, EMPTY);
    const pending = async () => (await trabajo().companies.mine(LAIA))[0]!.pending?.applicants;
    expect(await pending()).toBe(1);
    goTo('2027-01-06T10:00:00Z');
    expect(await pending()).toBeUndefined();
  });

  it('una alerta de un día pasado no se guarda, y las caducadas no ocupan plaza', async () => {
    const alert = (shiftDate: string, q: string) => trabajo().alerts.add(MARTA, { shiftDate, q });
    await expect(alert('2026-12-20', 'sala')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    for (let i = 0; i < 10; i += 1) await alert('2026-12-22', `sala${i}`);
    await expect(alert('2026-12-23', 'barra')).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    later(2 * DAY);
    expect((await alert('2026-12-23', 'barra')).fresh).toBe(0);
  });
});
