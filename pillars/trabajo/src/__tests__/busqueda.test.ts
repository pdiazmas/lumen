import { SAME, sameTrade, searchWords, stem } from '../words';
import {
  DAY,
  LAIA,
  MARTA,
  POL,
  later,
  laiaCompany,
  noticesOf,
  offer,
  profile,
  search,
  trabajo,
} from './harness';

const titles = async (q: string) => (await search(POL, { q })).map((card) => card.title);

describe('Buscar como se habla (TRA-05)', () => {
  it('el plural y el género no cambian lo que se busca', () => {
    for (const word of ['camarero', 'camarera', 'camareros', 'camareras']) {
      expect(stem(word)).toBe('camarer');
    }
    expect(stem('conductores')).toBe('conductor');
    expect(stem('barra')).toBe('barra');
    expect(['peones', 'bares', 'waitress'].map(stem)).toEqual(['peon', 'bar', 'waitress']);
    expect(searchWords('trabajo de camarero, lleida').map(({ forms }) => forms[0])).toEqual([
      'camarer',
      'lleida'.slice(0, 5),
    ]);
  });

  it('una palabra que también es de JavaScript no rompe la búsqueda', async () => {
    for (const q of ['constructor', 'constructores', '__proto__', 'toString']) {
      expect(await titles(q)).toEqual([]);
    }
  });

  it.each([
    ['camareros', 'Camarero o camarera de sala'],
    ['«camarera»?', 'Camarero o camarera de sala'],
    ['camarero - lleida', 'Camarero o camarera de sala'],
    ['camarero.', 'Camarero o camarera de sala'],
    ['cambrer', 'Camarero o camarera de sala'],
    ['hostelería', 'Camarero o camarera de sala'],
    ['trabajo en hosteleria', 'Camarero o camarera de sala'],
    ['camarero, lleida', 'Camarero o camarera de sala'],
    ['tecnología', 'Diseñador o diseñadora de producto'],
    ['figma', 'Diseñador o diseñadora de producto'],
    ['media jornada', 'Auxiliar administrativo de recepción'],
    ['teletrabajo', 'Desarrollador o desarrolladora móvil'],
    ['can segre', 'Camarero o camarera de sala'],
  ])('«%s» encuentra «%s»', async (q, title) => {
    expect(await titles(q)).toContain(title);
  });

  it('cada palabra de la tabla de equivalencias se alcanza al buscarla', () => {
    for (const word of Object.entries(SAME).flat(2)) {
      expect([stem(word), stem(`${word}a`)]).toContain(word);
    }
  });

  it.each([
    ['bar', 'Bar de la plaza', 'Vigilante en Barcelona'],
    ['bares', 'Bar de la plaza', 'Vigilante en Barcelona'],
    ['moto', 'Reparto en moto', 'Soporte remoto'],
    ['ventas', 'Responsable de ventas', 'Control de inventarios'],
    ['c++', 'Programar en C++', 'Programar en C'],
  ])('«%s» encuentra «%s» y no «%s»', async (q, yes, no) => {
    const company = await laiaCompany();
    for (const title of [yes, no]) {
      await trabajo().jobs.publish(LAIA, company.id, offer({ title, category: 'educacion' }));
    }
    const found = await titles(q);
    expect(found).toContain(yes);
    expect(found).not.toContain(no);
  });

  it('«trabajo» a secas las enseña todas', async () => {
    expect(await titles('trabajo')).toEqual((await search(POL)).map((card) => card.title));
  });

  it('el rango no es el oficio al recomendar', () => {
    expect(sameTrade('Auxiliar de geriatría', ['Auxiliar administrativa'])).toBe(false);
    expect(sameTrade('Técnico de sonido', ['Técnica de rayos'])).toBe(false);
    expect(sameTrade('Auxiliar administrativo', ['Auxiliar administrativa'])).toBe(true);
    expect(sameTrade('Cambrera de sala', ['Camarero'])).toBe(true);
  });

  it('todas las palabras tienen que estar', async () => {
    expect(await titles('camarero figma')).toEqual([]);
    expect(await titles('astronauta')).toEqual([]);
  });

  it('los turnos salen por el día en que se trabajan, y la página siguiente sigue ahí', async () => {
    const company = await laiaCompany();
    const days = ['2027-01-20', '2026-12-29', '2027-01-05'];
    for (const shiftDate of days) {
      await trabajo().jobs.publish(
        LAIA,
        company.id,
        offer({
          title: `Turno del ${shiftDate}`,
          contract: 'turno',
          schedule: 'horas',
          shiftDate,
          salary: { minCents: 1100, maxCents: 1300, period: 'hora', agreement: 'Hostelería' },
        }),
      );
    }
    const query = { schedule: 'horas' as const, company: company.id };
    const shown = await search(POL, query);
    expect(shown.map((card) => card.shiftDate)).toEqual([...days].sort());
    expect(
      (await search(POL, { contract: 'turno', company: company.id })).map((card) => card.id),
    ).toEqual(shown.map((card) => card.id));
    const rest = await trabajo().jobs.search(POL, { ...query, after: shown[0]!.id });
    expect(rest.jobs.map((card) => card.shiftDate)).toEqual([...days].sort().slice(1));
    // En una alerta, lo último publicado va delante, también en las páginas siguientes.
    const { id } = await trabajo().alerts.add(POL, query);
    const { jobs: news } = await trabajo().alerts.open(POL, id);
    expect(news.map((card) => card.shiftDate)).toEqual([...days].reverse());
    const more = await search(POL, { ...query, order: 'recientes', after: news[0]!.id });
    expect(more).toEqual(news.slice(1));
  });
});

describe('Lo que se sabe de una candidatura propia', () => {
  const applied = async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().profiles.save(MARTA, profile());
    const { id } = await trabajo().applications.apply(MARTA, job.id, {
      coverLetter: 'Me gustaría trabajar con vosotros.',
      answers: [{ questionId: job.questions[0]!.id, answer: 'Sí' }],
    });
    return { id, job, company };
  };

  it('se puede volver a leer lo que se envió, y solo quien lo envió', async () => {
    const { id } = await applied();
    expect(await trabajo().applications.sent(MARTA, id)).toEqual({
      coverLetter: 'Me gustaría trabajar con vosotros.',
      answers: [{ question: '¿Tienes carné de manipulador?', answer: 'Sí' }],
    });
    for (const other of [LAIA, POL]) {
      await expect(trabajo().applications.sent(other, id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
  });

  it('si la oferta se cierra sin decidir, quien espera se entera; a la descartada no se le repite', async () => {
    const { id, job } = await applied();
    await trabajo().jobs.close(LAIA, job.id);
    expect(await noticesOf(MARTA)).toContain('trabajo.closed:null');
    await trabajo().applications.setStatus(LAIA, id, 'descartada');
    expect(await noticesOf(MARTA)).toEqual(['trabajo.status:descartada']);
    later(8 * DAY);
    expect(await noticesOf(MARTA)).toEqual([]);
  });

  it('si nadie la renueva y deja de verse, también se entera', async () => {
    await applied();
    later(89 * DAY);
    expect(await noticesOf(MARTA)).toEqual([]);
    later(2 * DAY);
    expect(await noticesOf(MARTA)).toEqual(['trabajo.closed:null']);
    later(8 * DAY);
    expect(await noticesOf(MARTA)).toEqual([]);
  });

  it('el panel dice en qué oferta hay gente por mirar, y no se lo dice a un empleado', async () => {
    const { job, company } = await applied();
    const row = async () =>
      (await trabajo().jobs.ofCompany(LAIA, company.id)).jobs.find((card) => card.id === job.id);
    expect((await row())!.unopened).toBe(1);
    await trabajo().applications.applicants(LAIA, job.id);
    expect((await row())!.unopened).toBeUndefined();
  });

  it('las retiradas no cuentan en la analítica', async () => {
    const { id, company } = await applied();
    const received = async () => (await trabajo().stats.ofCompany(LAIA, company.id)).applications;
    await trabajo().applications.setStatus(LAIA, id, 'descartada');
    expect(await received()).toBe(1);
    await trabajo().applications.withdraw(MARTA, id);
    expect(await received()).toBe(0);
  });
});
