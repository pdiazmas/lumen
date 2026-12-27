import type { Applicant, Job, WorkContract } from '@lumen/contracts';
import { fireEvent, screen } from '@testing-library/react-native';
import { dayFromToday } from '@/shell/calendarDay';

/** Un perfil profesional que ya vale para inscribirse. */
export const PROFILE = {
  name: 'Marta Soler',
  headline: 'Cinco años de sala',
  about: '',
  province: 'lleida' as const,
  experience: [],
  education: [],
  skills: [],
  languages: [],
  availability: 'inmediata' as const,
  openToWork: true,
};

/** Identificadores que se distinguen por el final. */
export const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;

export const COMPANY = {
  id: id('005a1'),
  name: 'Can Segre',
  sector: 'hosteleria' as const,
  city: 'Lleida',
  verified: true,
  responseHours: null as number | null,
};
export const JOB: Job = {
  id: id('005b1'),
  title: 'Refuerzo de barra',
  company: COMPANY,
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'completa',
  contract: 'indefinido',
  shiftDate: null,
  salary: { minCents: 1_950_000, maxCents: 2_150_000, period: 'anual', agreement: 'Hostelería' },
  publishedAt: '2026-12-20T10:00:00.000Z',
  applicants: 1,
  applied: null,
  open: true,
  description: 'Barra y terraza.',
  skills: [],
  questions: [],
};
const { description: _d, skills: _s, questions: _q, ...card } = JOB;
export const CARD = card;
export const APPLICANT: Applicant = {
  id: id('005d1'),
  status: 'finalista',
  createdAt: '2026-12-21T10:00:00.000Z',
  profile: PROFILE,
  coverLetter: '',
  answers: [],
  rating: null,
  chatWith: id('00201'),
  contracted: false,
};
/** Un turno de hoy ya firmado por las dos partes, visto desde la empresa. */
export const CONTRACT: WorkContract = {
  id: id('005f7'),
  side: 'empresa',
  jobTitle: 'Refuerzo de barra',
  companyId: COMPANY.id,
  companyName: 'Can Segre',
  workerName: 'Marta Soler',
  payCents: 1100,
  period: 'hora',
  agreement: 'Hostelería',
  hours: 5,
  totalCents: 5500,
  startsOn: dayFromToday(0),
  terms: '',
  companySignedAt: '2026-12-21T10:00:00.000Z',
  workerSignedAt: '2026-12-22T10:00:00.000Z',
  paidAt: null,
  myRating: null,
};

/** Rellena el formulario de publicar con un turno suelto: el día, `AAAA-MM-DD`, y lo que se paga. */
export async function fillShift(day: string, pay: string) {
  await fireEvent.changeText(await screen.findByLabelText('Puesto'), 'Refuerzo de barra');
  await fireEvent.changeText(screen.getByLabelText('Descripción'), 'Barra y terraza.');
  await fireEvent.press(screen.getByRole('button', { name: 'Turno suelto' }));
  const typed = day.split('-').reverse().join('');
  await fireEvent.changeText(await screen.findByLabelText('Día del turno'), typed);
  await fireEvent.changeText(screen.getByLabelText('Hora de inicio'), '2000');
  await fireEvent.changeText(screen.getByLabelText('Horas'), '5');
  await fireEvent.press(screen.getByRole('button', { name: 'Lleida' }));
  await fireEvent.changeText(screen.getByLabelText('Bruto por hora (€)'), pay);
  await fireEvent.changeText(screen.getByLabelText('Convenio aplicable'), 'Hostelería');
}

/** El botón con ese nombre, cuando aparezca. */
export const button = (name: string | RegExp) => screen.findByRole('button', { name });
export const press = async (name: string | RegExp) => fireEvent.press(await button(name));
