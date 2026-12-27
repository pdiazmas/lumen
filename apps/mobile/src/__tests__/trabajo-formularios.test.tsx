import type { Job } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';
import { fillShift, PROFILE } from '@/testing/trabajoForms';
import { dayFromToday } from '@/shell/calendarDay';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const COMPANY = {
  id: id('006a1'),
  name: 'Can Segre',
  sector: 'eventos' as const,
  city: 'Lleida',
  verified: false,
  responseHours: null,
};
const OWN = { ...COMPANY, description: '', restaurantId: null, role: 'propietario' as const };
const JOB: Job = {
  id: id('006b1'),
  title: 'Refuerzo de barra',
  company: COMPANY,
  category: 'eventos',
  province: 'lleida',
  schedule: 'horas',
  contract: 'turno',
  shiftDate: dayFromToday(5),
  shiftPlan: { startsAt: '20:30', hours: 5, place: 'Carrer Major 1' },
  salary: { minCents: 1500, maxCents: 1500, period: 'hora', agreement: 'Hostelería' },
  publishedAt: '2026-12-20T10:00:00.000Z',
  applicants: 0,
  applied: null,
  open: true,
  description: 'Barra y terraza.',
  skills: [],
  questions: [],
};
const MINE = '/v1/trabajo/employer/companies';
const PANEL = `${MINE}/${COMPANY.id}`;
const JOB_PATH = `/v1/trabajo/jobs/${JOB.id}`;
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
const write = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);

beforeEach(() => signedIn());

describe('Un botón apagado dice por qué (TRA-16)', () => {
  test('cada dato que no vale lo dice en su campo, y nada se recorta al publicar', async () => {
    const calls = mockServer({ [MINE]: [{ companies: [OWN] }], [`${PANEL}/jobs`]: [JOB] });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar` });
    const day = dayFromToday(5);
    await fillShift(day, '15');
    const wrong = async (label: string, bad: string, message: string | RegExp, good: string) => {
      await write(label, bad);
      expect(await screen.findByText(message)).toBeTruthy();
      await press('Publicar oferta');
      expect(calls.some((c) => c.body)).toBe(false);
      await write(label, good);
      expect(screen.queryByText(message)).toBeNull();
    };
    await wrong(
      'Día del turno',
      '31022027',
      'Ese día no existe',
      day.split('-').reverse().join(''),
    );
    await wrong(
      'Día del turno',
      '01012090',
      'Elige un día de hoy a un año',
      day.split('-').reverse().join(''),
    );
    await wrong('Hora de inicio', '200', 'Te falta: Hora de inicio', '2000');
    await wrong('Convenio aplicable', 'ab', 'Te falta: Convenio aplicable', 'Hostelería');
    await wrong('Bruto por hora (€)', 'doce', 'Escribe solo la cifra: 11,50', '15');
    await wrong('Hasta (€)', 'xx', 'Escribe solo la cifra: 11,50', '');
    await wrong('Habilidades', 'c, sala', 'Cada habilidad, 2 letras como mínimo', 'sala');
    const questions = 'Preguntas para quien se inscribe';
    await wrong(questions, 'uno\ndos\ntres\ncuatro\ncinco\nseis', 'Como mucho, 5 preguntas', '');
    await wrong(questions, 'a'.repeat(161), 'Cada pregunta, de 2 a 160 letras', 'uno');
    await press('Publicar oferta');
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toMatchObject({ questions: [{ text: 'uno' }] }),
    );
  });

  test('con gente inscrita solo se ofrecen los textos y el sueldo', async () => {
    mockServer({ [MINE]: [{ companies: [OWN] }], [JOB_PATH]: [{ ...JOB, applicants: 1 }] });
    await renderRouter(routes(), {
      initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar?oferta=${JOB.id}`,
    });
    expect(await screen.findByDisplayValue('Refuerzo de barra')).toBeTruthy();
    for (const label of ['Hora de inicio', 'Horas', 'Convenio aplicable']) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
    expect(screen.queryByRole('button', { name: 'Lleida' })).toBeNull();
    expect(screen.getByLabelText('Dónde es el turno')).toBeTruthy();
  });
});

describe('Cerrar una hoja no tira lo escrito', () => {
  test('la carta de presentación sigue ahí al volver a abrirla', async () => {
    mockServer({
      [JOB_PATH]: [
        { ...JOB, questions: [{ id: id('006c1'), text: '¿Tienes coche?', options: null }] },
      ],
      '/v1/trabajo/profile': [{ profile: PROFILE }, { profile: PROFILE }],
      '/v1/trabajo/letters': [{ letters: [] }, { letters: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${JOB.id}` });
    await press('Inscribirme');
    expect(await screen.findByText('Te falta: ¿Tienes coche?')).toBeTruthy();
    await write('Carta de presentación', 'Llevo años en barra.');
    await press('Cerrar');
    await waitFor(() => expect(screen.queryByLabelText('Carta de presentación')).toBeNull());
    await press('Inscribirme');
    expect(await screen.findByDisplayValue('Llevo años en barra.')).toBeTruthy();
  });

  test('los datos de una empresa nueva también, y se dice qué falta', async () => {
    mockServer({
      [MINE]: [{ companies: [] }],
      '/v1/trabajo/profile': [{ profile: PROFILE }, { profile: PROFILE }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/empresas' });
    await press('Nueva empresa');
    await write('Nombre de la empresa', 'Taverna');
    expect(screen.getByText('Te falta: Ciudad')).toBeTruthy();
    await press('Cerrar');
    await press('Nueva empresa');
    expect(await screen.findByDisplayValue('Taverna')).toBeTruthy();
  });
});

describe('Registro de actividad (EMP-08)', () => {
  test('dice qué cambió y se puede leer entero', async () => {
    const entry = (n: number) => ({
      id: id(`007${String(n).padStart(2, '0')}`),
      action: 'oferta-editada' as const,
      actorName: 'Laia',
      subject: `Oferta ${n}`,
      changed: ['sueldo', 'provincia'] as ('sueldo' | 'provincia')[],
      at: '2026-12-21T10:00:00.000Z',
    });
    const page = { activity: Array.from({ length: 9 }, (_, n) => entry(n)), next: id('00708') };
    const calls = mockServer({
      [MINE]: [{ companies: [OWN] }],
      [`${PANEL}/jobs`]: [{ jobs: [] }],
      [`${PANEL}/activity`]: [page, page, { activity: [entry(20)] }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    expect((await screen.findAllByText(/^sueldo, provincia · Laia/)).length).toBe(8);
    await press('Ver todo');
    await press('Ver más');
    expect(await screen.findByText('Oferta corregida: Oferta 20')).toBeTruthy();
    expect(calls.filter((c) => c.path === `${PANEL}/activity`).at(-1)?.query).toBe(
      `?after=${id('00708')}`,
    );
  });
});
