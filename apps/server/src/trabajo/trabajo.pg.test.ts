import { WorkProfileSchema, workDay, type JobCreate } from '@lumen/contracts';
import { initCrypto, uuidv7 } from '@lumen/crypto';
import { createTrabajo, TRABAJO_MIGRATIONS, trabajoSchema, type Trabajo } from '@lumen/trabajo';
import { fakeIdentity } from '@lumen/trabajo/testing';
import { openDatabase } from '../database';
import { freshDatabase } from '../testing/postgres';
import { JOB_PROFILE } from '../testing/trabajo';
import { Client } from 'pg';

/**
 * Personas que hacen a la vez cosas que se pisan. Con PGlite se atienden de una en una y todo sale bien
 * aunque falte el cerrojo. Cada caso se repite porque el cruce depende de unos milisegundos.
 */
const TIMES = 25;
const identity = fakeIdentity();
let trabajo: Trabajo;
let sql: Client;
let close: () => Promise<void>;
let people = 0;

beforeAll(async () => {
  await initCrypto();
  const url = await freshDatabase('lumen_cruces');
  const opened = await openDatabase(url, trabajoSchema, TRABAJO_MIGRATIONS);
  close = opened.close;
  sql = new Client({ connectionString: url });
  await sql.connect();
  trabajo = createTrabajo({ db: opened.db, identity, clock: { now: () => new Date() } });
});
afterAll(async () => {
  await sql.end();
  await close();
});

const person = async () => {
  const id = uuidv7();
  people += 1;
  identity.usernames.set(`persona${people}`, id);
  await trabajo.profiles.save(id, WorkProfileSchema.parse(JOB_PROFILE));
  return { id, username: `persona${people}` };
};
const company = { sector: 'hosteleria' as const, city: 'Lleida', description: '' };
const owned = async () => {
  const owner = await person();
  const { id } = await trabajo.companies.create(owner.id, { ...company, name: `Bar ${people}` });
  return { owner: owner.id, id };
};
const manager = async (at: { owner: string; id: string }) => {
  const { id, username } = await person();
  await trabajo.companies.addMember(at.owner, at.id, { username, role: 'gestor' });
  await trabajo.companies.answerInvitation(id, at.id, true);
  return id;
};
const day = (days: number) => workDay(new Date(), days);
const offer = (change: Partial<JobCreate> = {}): JobCreate => ({
  title: 'Camarera',
  description: 'Barra y sala.',
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'completa',
  contract: 'indefinido',
  salary: { minCents: 2_100_000, maxCents: 2_100_000, period: 'anual', agreement: 'Hostelería' },
  skills: [],
  questions: [],
  ...change,
});
const shift = (): JobCreate =>
  offer({
    contract: 'turno',
    schedule: 'horas',
    shiftDate: day(5),
    shiftPlan: { startsAt: '20:00', hours: 5, place: '' },
    salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
  });
const finalist = async (at: { owner: string; id: string }, worker: string, input = offer()) => {
  const job = await trabajo.jobs.publish(at.owner, at.id, input);
  const sent = await trabajo.applications.apply(worker, job.id, { coverLetter: '', answers: [] });
  await trabajo.applications.setStatus(at.owner, sent.id, 'finalista');
  return { jobId: job.id, applicationId: sent.id };
};
const terms = { startsOn: day(5), hours: null, terms: '' };

/** Hace las cosas a la vez, cada una con un pequeño desfase, y dice con qué código falla cada una. */
const together = (...actions: (() => Promise<unknown>)[]) =>
  Promise.all(
    actions.map(async (action) => {
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 8));
      return action().then(
        () => 'bien',
        (error: { code?: string }) => error.code ?? String(error),
      );
    }),
  );
const repeat = async (once: () => Promise<void>) => {
  for (let i = 0; i < TIMES; i += 1) await once();
};
const count = async (query: string, values: unknown[]) =>
  Number((await sql.query<{ n: string }>(query, values)).rows[0]!.n);
const owners = (companyId: string) =>
  count(
    `select count(*) as n from trabajo.members where company_id = $1 and role = 'propietario'`,
    [companyId],
  );

test('una empresa nunca queda abierta sin nadie que responda', () =>
  repeat(async () => {
    const at = await owned();
    const other = await manager(at);
    await together(
      () => trabajo.purgeAccount(at.owner),
      () => trabajo.companies.removeMember(other, at.id, other),
    );
    const open = await count(
      'select count(*) as n from trabajo.companies where id = $1 and closed_at is null',
      [at.id],
    );
    expect(await owners(at.id)).toBe(open);
  }));

test('traspasar la empresa a quien se está yendo no la deja sin dueño', () =>
  repeat(async () => {
    const at = await owned();
    const other = await manager(at);
    await trabajo.companies.offer(at.owner, at.id, other);
    await together(
      () => trabajo.companies.acceptOffer(other, at.id),
      () => trabajo.companies.removeMember(other, at.id, other),
    );
    expect(await owners(at.id)).toBe(1);
  }));

test('enviar otro contrato mientras la persona se retira no se queda bloqueado', () =>
  repeat(async () => {
    const [at, worker] = [await owned(), (await person()).id];
    const { applicationId } = await finalist(at, worker);
    await trabajo.contracts.offer(at.owner, applicationId, terms);
    await sql.query(
      `update trabajo.contracts set starts_on = '2020-01-01' where application_id = $1`,
      [applicationId],
    );
    const [sent, withdrawn] = await together(
      () => trabajo.contracts.offer(at.owner, applicationId, terms),
      () => trabajo.applications.withdraw(worker, applicationId),
    );
    expect(['bien', 'CONFLICT', 'NOT_FOUND']).toContain(sent);
    expect(withdrawn).toBe('bien');
  }));

test('una empresa que se cierra no deja contratos ni ofertas vivos', () =>
  repeat(async () => {
    const [at, worker] = [await owned(), (await person()).id];
    const { applicationId } = await finalist(at, worker);
    const [gone] = await together(
      () => trabajo.purgeAccount(at.owner),
      () => trabajo.contracts.offer(at.owner, applicationId, terms),
      () => trabajo.jobs.publish(at.owner, at.id, offer({ title: 'Cocinera' })),
    );
    expect(gone).toBe('bien');
    expect(
      await count(
        `select (select count(*) from trabajo.contracts where company_id = $1 and cancelled_at is null)
          + (select count(*) from trabajo.jobs where company_id = $1 and closed_at is null) as n`,
        [at.id],
      ),
    ).toBe(0);
  }));

test('de dos turnos a la misma hora solo se firma uno', () =>
  repeat(async () => {
    const worker = (await person()).id;
    const ids = [];
    for (const at of [await owned(), await owned()]) {
      const { applicationId } = await finalist(at, worker, shift());
      const sent = await trabajo.contracts.offer(at.owner, applicationId, { ...terms, hours: 5 });
      ids.push(sent.id);
    }
    const signed = await together(...ids.map((id) => () => trabajo.contracts.sign(worker, id)));
    expect(signed.sort()).toEqual(['SHIFT_OVERLAP', 'bien']);
  }));

test('el contrato lleva el sueldo que tiene la oferta cuando se envía', () =>
  repeat(async () => {
    const [at, worker] = [await owned(), (await person()).id];
    const { applicationId, jobId } = await finalist(at, worker);
    const salary = { ...offer().salary, minCents: 2_500_000, maxCents: 2_500_000 };
    await together(
      () => trabajo.contracts.offer(at.owner, applicationId, terms),
      () => trabajo.jobs.update(at.owner, jobId, offer({ salary })),
    );
    // Los identificadores van por orden: un contrato apuntado después de la mejora lleva la mejora.
    const { rows } = await sql.query<{ action: string }>(
      `select action from trabajo.activity where company_id = $1
        and action in ('contrato-enviado', 'oferta-editada') order by id`,
      [at.id],
    );
    const improved = rows[0]!.action === 'oferta-editada';
    expect(
      await count('select pay_cents as n from trabajo.contracts where application_id = $1', [
        applicationId,
      ]),
    ).toBe(improved ? 2_500_000 : 2_100_000);
  }));

test('los topes de empresas y de ofertas se cumplen aunque lleguen a la vez', async () => {
  const at = await owned();
  await together(
    ...Array.from(
      { length: 6 },
      (_, n) => () => trabajo.companies.create(at.owner, { ...company, name: `Otro bar ${n}` }),
    ),
    ...Array.from(
      { length: 24 },
      (_, n) => () => trabajo.jobs.publish(at.owner, at.id, offer({ title: `Puesto ${n}` })),
    ),
  );
  expect(await trabajo.companies.mine(at.owner)).toHaveLength(3);
  expect(await count('select count(*) as n from trabajo.jobs where company_id = $1', [at.id])).toBe(
    20,
  );
});

test('nadie se inscribe con las preguntas de antes si la empresa las cambia a la vez', () =>
  repeat(async () => {
    const [at, worker] = [await owned(), (await person()).id];
    const asking = (text: string) => offer({ questions: [{ text, options: null }] });
    const job = await trabajo.jobs.publish(at.owner, at.id, asking('¿Sabes llevar bandeja?'));
    const answers = [{ questionId: job.questions[0]!.id, answer: 'Sí.' }];
    const done = await together(
      () => trabajo.applications.apply(worker, job.id, { coverLetter: '', answers }),
      () => trabajo.jobs.update(at.owner, job.id, asking('¿Hablas inglés?')),
    );
    expect(done.filter((code) => code === 'bien')).toHaveLength(1);
  }));
