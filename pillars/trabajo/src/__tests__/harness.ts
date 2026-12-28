/** Lo común a las pruebas de Trabajo: personas, una Cartera de mentira y empresas de prueba. */
import type { JobCreate, JobSearch, LumenError, WorkProfileInput } from '@lumen/contracts';
import type { WalletPort } from '../context';
import { createTestTrabajo, fakeIdentity, testDatabase } from '../testing';

export const MARTA = '01900000-0000-7000-8000-000000000001';
export const LAIA = '01900000-0000-7000-8000-000000000002';
export const POL = '01900000-0000-7000-8000-000000000003';
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** El reloj de las pruebas empieza el 21-12-2026; los turnos son el 9 de enero. */
export const SHIFT_DAY = '2027-01-09';
export const UNTIL_SHIFT = 19 * DAY;

export let env: Awaited<ReturnType<typeof createTestTrabajo>>;
export let identity: ReturnType<typeof fakeIdentity>;
/** Lo que hace la Cartera de prueba, para que cada prueba la estropee a su manera. */
export const bank = {
  /** Pagos hechos de verdad. */
  paid: [] as { payerId: string; to: string; amountCents: number; idempotencyKey: string }[],
  /** No llega a responder ni a pagar. */
  down: false,
  /** Paga, pero la respuesta se pierde por el camino. */
  answerLost: false,
  /** Dice que no con este motivo. */
  refusal: null as LumenError | null,
  /** Lo que pasa mientras la Cartera está pagando. */
  meanwhile: null as (() => Promise<unknown>) | null,
  /** Personas sin cuenta en Banco. */
  without: new Set<string>(),
  /** Lo que tiene cada persona en su cuenta. */
  balanceCents: 100_000,
};
const wallet: WalletPort = {
  pay: async (payerId, payment) => {
    await bank.meanwhile?.();
    if (bank.down) throw new Error('Cartera caída');
    if (bank.refusal) throw bank.refusal;
    // Como la Cartera de verdad, el turno es de toda la empresa: lo pague quien lo pague, una vez.
    if (!bank.paid.some((done) => done.idempotencyKey === payment.idempotencyKey)) {
      bank.paid.push({ payerId, ...payment });
    }
    if (bank.answerLost) throw new Error('Conexión cortada');
    return { id: payment.idempotencyKey };
  },
  canReceive: async (ids) => new Set(ids.filter((id) => !bank.without.has(id))),
  balance: async (id) => (bank.without.has(id) ? 0 : bank.balanceCents),
};
export const trabajo = () => env.trabajo;
/** El centro de avisos de una persona: qué tipo de aviso y con qué detalle. */
export const noticesOf = async (accountId: string) =>
  (await trabajo().center.notices!({ accountId, sessionId: 's' })).map(
    ({ kind, detail }) => `${kind}:${detail}`,
  );
export const later = (ms: number) => {
  env.clock.offsetMs += ms;
};

export const profile = (change: Partial<WorkProfileInput> = {}): WorkProfileInput => ({
  name: 'Marta Vila',
  headline: 'Camarera con cinco años de sala',
  about: '',
  province: 'lleida',
  experience: [{ role: 'Camarera', company: 'Bar Central', fromYear: 2021, toYear: null }],
  education: [],
  skills: ['sala', 'catalán', 'sala'],
  languages: [{ name: 'Catalán', level: 'nativo' }],
  availability: 'inmediata',
  openToWork: true,
  ...change,
});

export const offer = (change: Partial<JobCreate> = {}): JobCreate => ({
  title: 'Ayudante de cocina',
  description: 'Preparación de mise en place y limpieza de partida.',
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'completa',
  contract: 'temporal',
  salary: {
    minCents: 1_850_000,
    maxCents: 1_950_000,
    period: 'anual',
    agreement: 'Convenio de hostelería de Cataluña',
  },
  skills: ['cocina'],
  questions: [{ text: '¿Tienes carné de manipulador?', options: ['Sí', 'No'] }],
  ...change,
});

/** Las ofertas de la primera página de una búsqueda. */
export const search = async (viewer: string, query: JobSearch = {}) =>
  (await trabajo().jobs.search(viewer, query)).jobs;
export const job = async (title: string, viewer = MARTA) => {
  const cards = await search(viewer);
  return trabajo().jobs.get(viewer, cards.find((card) => card.title === title)!.id);
};
export const answersFor = async (title: string, answers: string[]) => {
  const { id, questions } = await job(title);
  return { id, answers: questions.map((q, i) => ({ questionId: q.id, answer: answers[i]! })) };
};
/** Laia crea su empresa: hace falta su perfil profesional. */
export const laiaCompany = async () => {
  await trabajo().profiles.save(LAIA, profile({ name: 'Laia Soler' }));
  return trabajo().companies.create(LAIA, {
    name: 'Taverna Laia',
    sector: 'hosteleria',
    city: 'Lleida',
    description: 'Tapas y vermut.',
  });
};

/** Laia publica un turno de 11 €/h, Marta se inscribe y queda finalista. */
export const finalist = async () => {
  const company = await laiaCompany();
  const job = await trabajo().jobs.publish(
    LAIA,
    company.id,
    offer({
      title: 'Refuerzo de barra',
      contract: 'turno',
      schedule: 'horas',
      shiftDate: SHIFT_DAY,
      questions: [],
      salary: { minCents: 1100, maxCents: 1300, period: 'hora', agreement: 'Hostelería' },
    }),
  );
  await trabajo().profiles.save(MARTA, profile());
  const sent = await trabajo().applications.apply(MARTA, job.id, {
    coverLetter: '',
    answers: [],
  });
  return { company, job, applicationId: sent.id };
};
/** Se inscribe una persona por cada plazo, y la empresa contesta a cada una a esas horas. */
export const respondIn = async (jobId: string, hours: number[]) => {
  const sent = [];
  for (const i of hours.keys()) {
    const someone = `01900000-0000-7000-8000-0000000007${String(i).padStart(2, '0')}`;
    await trabajo().profiles.save(someone, profile());
    sent.push(await trabajo().applications.apply(someone, jobId, { coverLetter: '', answers: [] }));
  }
  let passed = 0;
  for (const [i, { id }] of sent.entries()) {
    later((hours[i]! - passed) * HOUR);
    passed = hours[i]!;
    await trabajo().applications.setStatus(LAIA, id, 'en-proceso');
  }
  return sent;
};
export const responseHours = async () => (await trabajo().companies.mine(LAIA))[0]!.responseHours;
export const OFFER = { startsOn: SHIFT_DAY, hours: 5, terms: 'De 20:00 a 01:00.' };
/** Un turno ya firmado por Marta, listo para trabajarse. */
export const signedShift = async () => {
  const { applicationId, ...rest } = await finalist();
  await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
  const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
  await trabajo().contracts.sign(MARTA, id);
  return { id, applicationId, ...rest };
};
/** Alguien con perfil entra en el equipo de la empresa de Laia. */
export const join = async (
  companyId: string,
  accountId: string,
  username: string,
  role: 'gestor' | 'empleado' = 'gestor',
) => {
  identity.usernames.set(username, accountId);
  await trabajo().profiles.save(accountId, profile({ name: username }));
  await trabajo().companies.addMember(LAIA, companyId, { username, role });
  await trabajo().companies.answerInvitation(accountId, companyId, true);
};

// Una base por archivo, vaciada entre pruebas: crearla cuesta mucho más que casi cualquier prueba.
let database: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  database = await testDatabase();
});
afterAll(() => database.client.close());

beforeEach(async () => {
  await database.clear();
  identity = fakeIdentity();
  Object.assign(bank, {
    paid: [],
    down: false,
    answerLost: false,
    refusal: null,
    meanwhile: null,
    without: new Set(),
    balanceCents: 100_000,
  });
  env = await createTestTrabajo(identity, wallet, database);
});

/** El turno de Laia, enviado a Marta como contrato y aún sin firmar. */
export const sentShift = async () => {
  const found = await finalist();
  await trabajo().applications.setStatus(LAIA, found.applicationId, 'finalista');
  const { id } = await trabajo().contracts.offer(LAIA, found.applicationId, OFFER);
  return { ...found, id };
};

/** La empresa pasa a otra persona: quien la tiene la ofrece y la otra acepta. */
export async function handOver(ownerId: string, companyId: string, heirId: string): Promise<void> {
  await trabajo().companies.offer(ownerId, companyId, heirId);
  await trabajo().companies.acceptOffer(heirId, companyId);
}
