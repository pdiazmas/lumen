import type {
  ApplicationStatus,
  ContractSide,
  CompanyRole,
  JobCategory,
  JobChange,
  JobContract,
  JobProvince,
  JobQuery,
  JobQuestion,
  JobReportReason,
  JobSchedule,
  SalaryPeriod,
  ShiftPlan,
  WorkProfile,
} from '@lumen/contracts';
import { plain } from '@lumen/search';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Esquema de Trabajo, en su propia base de datos (NFR-08). */
export const trabajo = pgSchema('trabajo');

const at = (name: string) => timestamp(name, { withTimezone: true });

/** Perfil profesional (TRA-01): propio de este modo, sin datos de Social ni de Citas. */
export const profiles = trabajo.table('profiles', {
  accountId: uuid('account_id').primaryKey(),
  data: jsonb('data').$type<WorkProfile>().notNull(),
  updatedAt: at('updated_at').notNull(),
});

export const companies = trabajo.table('companies', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  sector: text('sector').$type<JobCategory>().notNull(),
  city: text('city').notNull(),
  description: text('description').notNull(),
  /** El nombre como se busca, ya sin tildes ni mayúsculas. */
  searchName: text('search_name')
    .notNull()
    .generatedAlwaysAs((): SQL => plain(companies.name)),
  /** Insignia de reclutador verificado: la pone LUMEN, nunca la empresa (TRA-20). */
  verified: boolean('verified').notNull().default(false),
  responseHours: integer('response_hours'),
  /** Cuándo contestó por última vez a alguien: lo de hace meses ya no dice lo que tarda. */
  answeredAt: at('answered_at'),
  /** Restaurante de Comida que es esta empresa (TRA-29); el servidor comprueba que es suyo. */
  restaurantId: uuid('restaurant_id'),
  createdAt: at('created_at').notNull(),
  /** Quien respondía de ella borró su cuenta y nadie la heredó: ya no se ve. */
  closedAt: at('closed_at'),
});

/** Quién puede actuar por la empresa y con qué rol (EMP-01). */
export const members = trabajo.table(
  'members',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    accountId: uuid('account_id').notNull(),
    role: text('role').$type<CompanyRole>().notNull(),
    /** Invitación sin aceptar: hasta que la persona dice que sí no forma parte del equipo (SEG-36). */
    pending: boolean('pending').notNull().default(false),
    /** El usuario que se escribió al invitar: es lo que ve la empresa hasta que la persona acepta. */
    username: text('username'),
    /** Desde cuándo se le ofrece ser quien responda de la empresa: no pasa hasta que acepta. */
    offeredAt: at('offered_at'),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.accountId] }),
    index('members_account_idx').on(t.accountId),
  ],
);

export const jobs = trabajo.table(
  'jobs',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').$type<JobCategory>().notNull(),
    province: text('province').$type<JobProvince>().notNull(),
    schedule: text('schedule').$type<JobSchedule>().notNull(),
    contract: text('contract').$type<JobContract>().notNull(),
    /** Día del turno suelto, `AAAA-MM-DD` (TRA-24). */
    shiftDay: text('shift_day'),
    /** Hora de inicio, duración y lugar del turno; los antiguos no los llevan. */
    shiftPlan: jsonb('shift_plan').$type<ShiftPlan>(),
    salaryMinCents: integer('salary_min_cents').notNull(),
    salaryMaxCents: integer('salary_max_cents').notNull(),
    salaryPeriod: text('salary_period').$type<SalaryPeriod>().notNull(),
    agreement: text('agreement').notNull(),
    skills: text('skills').array().notNull(),
    questions: jsonb('questions').$type<JobQuestion[]>().notNull(),
    publishedAt: at('published_at').notNull(),
    /** Cuándo se reabrió por última vez: vuelve a contar el plazo en que se ve. */
    renewedAt: at('renewed_at'),
    closedAt: at('closed_at'),
    /** Retirada por denuncias hasta que la revise una persona (TRA-36). */
    hiddenAt: at('hidden_at'),
    /** Cuándo la dio por buena una persona de LUMEN: ya no la retiran solas las denuncias. */
    reviewedAt: at('reviewed_at'),
    /** Cuándo la retiró una persona de LUMEN, y no las denuncias solas. */
    removedAt: at('removed_at'),
    /** Lo que mira la búsqueda, ya sin tildes ni mayúsculas. */
    searchText: text('search_text')
      .notNull()
      .generatedAlwaysAs((): SQL =>
        plain(sql`${jobs.title} || ' ' || ${jobs.description} || ' ' || ${jobs.province}`),
      ),
  },
  (t) => [
    index('jobs_company_idx').on(t.companyId, t.id),
    index('jobs_published_idx').on(t.publishedAt),
    // Lo que enseña la página de una empresa, sin recorrer las ofertas de las demás.
    index('jobs_company_open_idx')
      .on(t.companyId, t.publishedAt.desc(), t.id.desc())
      .where(sql`${t.closedAt} is null and ${t.hiddenAt} is null`),
    // Una oferta sin salario no se publica (TRA-33): también lo impide la base de datos.
    check('jobs_salary_positive', sql`${t.salaryMinCents} > 0`),
    check('jobs_salary_band', sql`${t.salaryMaxCents} >= ${t.salaryMinCents}`),
    check('jobs_agreement_present', sql`length(${t.agreement}) >= 3`),
  ],
);

export const applications = trabajo.table(
  'applications',
  {
    id: uuid('id').primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id),
    candidateId: uuid('candidate_id').notNull(),
    status: text('status').$type<ApplicationStatus>().notNull(),
    coverLetter: text('cover_letter').notNull(),
    answers: jsonb('answers').$type<{ questionId: string; answer: string }[]>().notNull(),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
    /** Cuándo la empresa decidió algo por primera vez; abrirla no cuenta como respuesta (TRA-20). */
    respondedAt: at('responded_at'),
    /** Lo que se veía de la persona al descartarla: lo que cambie después ya no le llega a la empresa. */
    discardedAs: jsonb('discarded_as').$type<{ name: string; headline: string }>(),
    /**
     * Retirada después de descartada: se borra lo que mandó, pero queda que se descartó, para que
     * volver a inscribirse no la devuelva como nueva.
     */
    withdrawnAt: at('withdrawn_at'),
  },
  (t) => [
    uniqueIndex('applications_once_idx').on(t.jobId, t.candidateId),
    index('applications_candidate_idx').on(t.candidateId, t.id),
    // Las que nadie ha abierto son pocas: el panel y los avisos las cuentan sin leer las demás.
    index('applications_new_idx')
      .on(t.jobId, t.createdAt)
      .where(sql`${t.status} = 'enviada'`),
  ],
);

/** Búsquedas guardadas que avisan de ofertas nuevas (TRA-13). */
export const alerts = trabajo.table(
  'alerts',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    query: jsonb('query').$type<JobQuery>().notNull(),
    seenAt: at('seen_at').notNull(),
  },
  (t) => [index('alerts_owner_idx').on(t.ownerId, t.id)],
);

/** Denuncias de ofertas: una por persona y oferta (TRA-36). */
export const reports = trabajo.table(
  'reports',
  {
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id),
    reporterId: uuid('reporter_id').notNull(),
    reason: text('reason').$type<JobReportReason>().notNull(),
    at: at('at').notNull(),
    /** Una persona de LUMEN ya la miró y dio la oferta por buena: no vuelve a contar. */
    settled: boolean('settled').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.reporterId] })],
);

/**
 * Registro de actividad de la empresa (EMP-08): solo se añade. Lo único que se borra de un apunte es
 * el nombre de quien se da de baja o no llegó a entrar en el equipo.
 */
export const activity = trabajo.table(
  'activity',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    actorId: uuid('actor_id'),
    actorName: text('actor_name').notNull(),
    action: text('action').notNull(),
    subject: text('subject').notNull(),
    /** La persona que nombra `subject`, si nombra a una: al darse de baja se borra (PRO-04). */
    subjectId: uuid('subject_id'),
    /** Qué partes de la oferta cambiaron, en una corrección. */
    changed: jsonb('changed').$type<JobChange[]>(),
    at: at('at').notNull(),
  },
  (t) => [index('activity_company_idx').on(t.companyId, t.id)],
);

/**
 * Contrato digital (TRA-26): lo que la empresa propone a una persona finalista y esta firma. Las
 * condiciones se copian de la oferta al crearlo: cambiar la oferta después no cambia lo firmado.
 */
export const contracts = trabajo.table(
  'contracts',
  {
    id: uuid('id').primaryKey(),
    applicationId: uuid('application_id').notNull(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** Como se llamaba al enviarlo: cambiarle el nombre después no cambia lo firmado. */
    companyName: text('company_name').notNull(),
    workerId: uuid('worker_id').notNull(),
    workerName: text('worker_name').notNull(),
    jobTitle: text('job_title').notNull(),
    payCents: integer('pay_cents').notNull(),
    period: text('period').$type<SalaryPeriod>().notNull(),
    agreement: text('agreement').notNull(),
    hours: integer('hours'),
    shiftPlan: jsonb('shift_plan').$type<ShiftPlan>(),
    startsOn: text('starts_on').notNull(),
    /** Los contratos anteriores a la ronda 4 no dicen de qué tipo era la oferta. */
    jobContract: text('job_contract').$type<JobContract>(),
    endsOn: text('ends_on'),
    terms: text('terms').notNull(),
    companySignedBy: uuid('company_signed_by'),
    companySignedAt: at('company_signed_at').notNull(),
    workerSignedAt: at('worker_signed_at'),
    /** Las horas que las dos partes acordaron después, si no fueron las firmadas: son las que se pagan. */
    workedHours: integer('worked_hours'),
    /** Las que una parte propone y la otra aún no ha aceptado. */
    askedHours: integer('asked_hours'),
    askedHoursBy: text('asked_hours_by').$type<ContractSide>(),
    askedHoursAt: at('asked_hours_at'),
    /** Se está pagando: hasta que la Cartera conteste no se puede dejar sin efecto. */
    payingAt: at('paying_at'),
    paidAt: at('paid_at'),
    /** Movimiento de la Cartera con el que se pagó el turno (TRA-27). */
    paymentId: uuid('payment_id'),
    /** Cuándo pidió la empresa dejarlo sin efecto ya firmado: lo decide la persona. */
    releaseAskedAt: at('release_asked_at'),
    /** Rechazado o anulado sin firmar o, ya firmado, por la persona. */
    cancelledAt: at('cancelled_at'),
    cancelledBy: text('cancelled_by').$type<ContractSide>(),
  },
  (t) => [
    // Un contrato vivo por candidatura; si se anula, se puede enviar otro.
    uniqueIndex('contracts_application_live_idx')
      .on(t.applicationId)
      .where(sql`${t.cancelledAt} is null`),
    index('contracts_job_idx').on(t.jobId, t.workerId),
    index('contracts_worker_idx').on(t.workerId, t.id),
    index('contracts_company_idx').on(t.companyId, t.id),
    check('contracts_pay_positive', sql`${t.payCents} > 0`),
  ],
);

/** Valoraciones mutuas tras el trabajo (TRA-28): una por lado y contrato. */
export const ratings = trabajo.table(
  'ratings',
  {
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    side: text('side').$type<ContractSide>().notNull(),
    stars: integer('stars').notNull(),
    /** Ya no se pide: nadie lo leía. Queda lo escrito antes, hasta que su autor o su dueño se van. */
    comment: text('comment').notNull().default(''),
    at: at('at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.side] }),
    check('ratings_stars_range', sql`${t.stars} between 1 and 5`),
  ],
);

/** Cartas de presentación guardadas (TRA-02), pocas por persona. */
export const coverLetters = trabajo.table(
  'cover_letters',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    title: text('title').notNull(),
    text: text('text').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [index('cover_letters_owner_idx').on(t.ownerId, t.id)],
);
