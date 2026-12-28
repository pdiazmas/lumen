import { z } from 'zod';
import { IdempotencyKeySchema } from './banco';
import {
  INVISIBLE,
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LocaleSchema,
  RatingSummarySchema,
  visibleText,
} from './common';
import { UsernameSchema } from './identity';

/**
 * Trabajo (TRA): perfil profesional, ofertas con salario visible, candidaturas y empresas.
 * El perfil profesional es propio de este modo: no enseña nada de Social ni de Citas (NUC-09).
 */

export const JOB_CATEGORIES = [
  'hosteleria',
  'comercio',
  'tecnologia',
  'logistica',
  'salud',
  'administracion',
  'educacion',
  'eventos',
] as const;
export const JobCategorySchema = z.enum(JOB_CATEGORIES);
export type JobCategory = z.infer<typeof JobCategorySchema>;

export const JOB_SCHEDULES = ['completa', 'parcial', 'horas'] as const;
export const JobScheduleSchema = z.enum(JOB_SCHEDULES);
export type JobSchedule = z.infer<typeof JobScheduleSchema>;

/** Ofertas fijas, temporales o turnos sueltos por horas (TRA-16, TRA-24). */
export const JOB_CONTRACTS = ['indefinido', 'temporal', 'turno'] as const;
export const JobContractSchema = z.enum(JOB_CONTRACTS);
export type JobContract = z.infer<typeof JobContractSchema>;

/** Provincias donde hay ofertas de prueba; «remoto» no depende del lugar. */
export const JOB_PROVINCES = [
  'barcelona',
  'girona',
  'lleida',
  'tarragona',
  'madrid',
  'valencia',
  'remoto',
] as const;
export const JobProvinceSchema = z.enum(JOB_PROVINCES);
export type JobProvince = z.infer<typeof JobProvinceSchema>;

export const SALARY_PERIODS = ['anual', 'hora'] as const;
export const SalaryPeriodSchema = z.enum(SALARY_PERIODS);
export type SalaryPeriod = z.infer<typeof SalaryPeriodSchema>;

/** Tope de una retribución: un millón de euros. No es dinero que se mueva: solo se enseña. */
export const SALARY_MAX_CENTS = 100_000_000;
const SalaryCentsSchema = z.number().int().min(1).max(SALARY_MAX_CENTS);

const SalaryFields = {
  minCents: SalaryCentsSchema,
  maxCents: SalaryCentsSchema,
  period: SalaryPeriodSchema,
};

/**
 * Retribución de la oferta, obligatoria para publicar (TRA-33, CUM-08): banda en céntimos brutos
 * y convenio aplicable. Una cifra única se expresa con el mismo mínimo y máximo.
 */
export const SalarySchema = z
  .object({
    ...SalaryFields,
    agreement: z.string(),
  })
  .strict()
  .refine((salary) => salary.maxCents >= salary.minCents, { path: ['maxCents'] });
export type Salary = z.infer<typeof SalarySchema>;

/**
 * Salario mínimo interprofesional por año, en céntimos brutos: jornada completa anual y hora de
 * turno suelto (la jornada del personal eventual entre ocho horas). Al publicarse el decreto de un
 * año se añade su fila; hasta entonces vale la última.
 */
export const MINIMUM_WAGE = [
  { year: 2027, anual: 1_800_400, hora: 761 },
  { year: 2026, anual: 1_709_400, hora: 723 },
] as const;

/**
 * Lo mínimo que puede ofrecer una oferta el día en que se trabaja. A media jornada o por horas
 * sueltas en un contrato anual no hay cifra que comparar: depende de las horas.
 */
export function salaryFloorCents(
  offer: { schedule: JobSchedule; period: SalaryPeriod },
  day: string,
): number {
  if (offer.period === 'anual' && offer.schedule !== 'completa') return 1;
  const year = Number(day.slice(0, 4));
  const row = MINIMUM_WAGE.find((wage) => wage.year <= year) ?? MINIMUM_WAGE.at(-1)!;
  return row[offer.period];
}
/** Tope de la hora: por encima es casi seguro un sueldo mensual o anual mal puesto. */
export const HOURLY_MAX_CENTS = 50_000;

export const COMPANY_NAME_MAX = 60;
export const SCHOOL_NAME_MAX = 80;
export const JOB_TITLE_MAX = 80;
export const JOB_DESCRIPTION_MAX = 2000;
export const JOB_QUESTIONS_MAX = 5;
/** Un convenio no se nombra con menos letras. */
export const JOB_AGREEMENT_MIN = 3;
/** Letras de una pregunta. */
export const JOB_QUESTION_MAX = 160;
/** Con cuántos días de antelación se puede publicar un turno o empezar un contrato. */
export const START_MAX_DAYS = 366;
/** Días que se ve un puesto sin renovarlo: pasados, lo normal es que ya esté cubierto. */
export const JOB_OPEN_DAYS = 90;
export const JOB_OPTIONS_MAX = 5;
export const JOB_SKILLS_MAX = 8;
/** Letras de cada habilidad. */
export const SKILL_MAX = 30;
export const SHIFT_HOURS_MAX = 12;
export const ANSWER_MAX = 400;
export const COVER_LETTER_MAX = 1200;

/**
 * Texto corto de Trabajo: tiene que haber algo que leer (un nombre o un titular hecho solo de
 * caracteres invisibles se rechaza). Los esquemas de respuesta lo comparten: lo guardado ya pasó
 * por aquí, así que se vuelve a leer igual.
 */
const short = (max: number) => visibleText(max);
/** Texto largo que puede quedar vacío, sin caracteres que lo pinten distinto de como está guardado. */
const longText = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(INVISIBLE, '').trim())
    .pipe(z.string().max(max));
const SkillSchema = visibleText(SKILL_MAX, 2).transform((skill) => skill.toLowerCase());

/** Empresa que publica: la insignia y el tiempo de respuesta se ven en cada oferta (TRA-20). */
export const CompanyCardSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    sector: JobCategorySchema,
    city: z.string(),
    verified: z.boolean(),
    /** Horas que suele tardar en contestar a una candidatura; `null` si aún no hay datos. */
    responseHours: z.number().int().nullable(),
  })
  .strict();
export type CompanyCard = z.infer<typeof CompanyCardSchema>;

/** Desde dónde sigue una lista que pone delante lo pendiente: el puesto y el último elemento leído. */
export const RankedCursorSchema = z
  .string()
  .regex(/^\d{1,6}_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
export const RankedPageQuerySchema = z.object({ after: RankedCursorSchema.optional() }).strict();
export type RankedPageQuery = z.infer<typeof RankedPageQuerySchema>;

/** Pregunta de selección: con opciones es de elegir una; sin ellas, de respuesta libre (TRA-15). */
export const JobQuestionInputSchema = z
  .object({
    text: short(JOB_QUESTION_MAX),
    options: z.array(short(60)).min(2).max(JOB_OPTIONS_MAX).nullable(),
  })
  .strict();
export const JobQuestionSchema = JobQuestionInputSchema.extend({ id: IdSchema }).strict();
export type JobQuestion = z.infer<typeof JobQuestionSchema>;

export const APPLICATION_STATUSES = [
  'enviada',
  'vista',
  'en-proceso',
  'finalista',
  'descartada',
] as const;
export const ApplicationStatusSchema = z.enum(APPLICATION_STATUSES);
export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

/** A qué estados puede mover la empresa una candidatura desde el suyo (TRA-12); descartada es final. */
export const APPLICATION_NEXT: Record<
  ApplicationStatus,
  readonly Exclude<ApplicationStatus, 'enviada'>[]
> = {
  enviada: ['en-proceso', 'finalista', 'descartada'],
  vista: ['en-proceso', 'finalista', 'descartada'],
  'en-proceso': ['finalista', 'descartada'],
  // Volver atrás corrige un toque de más; con un contrato vivo, el servidor no lo permite.
  finalista: ['en-proceso', 'descartada'],
  descartada: [],
};

export const ShiftTimeSchema = z.iso.time({ precision: -1 });
export const SHIFT_PLACE_MAX = 120;
/** Cuándo empieza un turno suelto, cuánto dura y dónde es: sin eso no se sabe si encaja (TRA-24). */
export const ShiftPlanSchema = z
  .object({
    startsAt: ShiftTimeSchema,
    hours: z.number().int(),
    /** Dirección o punto de encuentro; vacía si se dice después. */
    place: z.string(),
  })
  .strict();
export type ShiftPlan = z.infer<typeof ShiftPlanSchema>;

export const JobCardSchema = z
  .object({
    id: IdSchema,
    title: z.string(),
    company: CompanyCardSchema,
    category: JobCategorySchema,
    province: JobProvinceSchema,
    schedule: JobScheduleSchema,
    contract: JobContractSchema,
    /** Día en que se trabaja un turno suelto (TRA-24); `null` en el resto de ofertas. */
    shiftDate: IsoDateSchema.nullable(),
    /** Solo en turnos publicados con su horario. */
    shiftPlan: ShiftPlanSchema.optional(),
    salary: SalarySchema,
    publishedAt: IsoDateTimeSchema,
    /** Personas ya inscritas (TRA-11). */
    applicants: z.number().int(),
    /** Estado de mi candidatura, si me he inscrito. */
    applied: ApplicationStatusSchema.nullable(),
    open: z.boolean(),
    /** Ya he firmado el contrato de esta oferta. */
    signed: z.literal(true).optional(),
    /** Me han enviado el contrato de esta oferta y falta que lo firme. */
    toSign: z.literal(true).optional(),
    /** Personas ya contratadas; solo lo ve el equipo de la empresa. */
    hires: z.number().int().optional(),
    /** Candidaturas que nadie de la empresa ha abierto; solo lo ve quien la gestiona. */
    unopened: z.number().int().optional(),
    /** Retirada por denuncias mientras LUMEN la revisa; solo lo ve el equipo de la empresa. */
    underReview: z.literal(true).optional(),
    /** Retirada por una persona de LUMEN: ya no hay nada pendiente de revisar. */
    removed: z.literal(true).optional(),
    /** Lleva demasiado abierta sin que nadie la renueve: reabrirla la renueva. Solo para su equipo. */
    stale: z.literal(true).optional(),
    /** Paga menos que el salario mínimo de este año: no se ve hasta subirlo. Solo para su equipo. */
    belowMinimum: z.literal(true).optional(),
    /** Último día en que se ve, si es pronto. Solo para su equipo. */
    expiresOn: IsoDateSchema.optional(),
  })
  .strict();
export type JobCard = z.infer<typeof JobCardSchema>;

/** Por qué se puede denunciar una oferta (TRA-36). */
export const JOB_REPORT_REASONS = [
  'pide-dinero',
  'pide-datos',
  'falsa',
  'discriminatoria',
] as const;

export const JobSchema = JobCardSchema.extend({
  description: z.string(),
  skills: z.array(z.string()),
  questions: z.array(JobQuestionSchema),
  /** Por qué la han denunciado, sin decir quién; solo mientras está en revisión y para su equipo. */
  reportedFor: z.array(z.enum(JOB_REPORT_REASONS)).optional(),
  /** Quien mira ya tiene firmado otro turno a esa hora: puede inscribirse, pero no firmar los dos. */
  clash: z.literal(true).optional(),
}).strict();
export type Job = z.infer<typeof JobSchema>;

/** `next` pide la página siguiente; sin él, no hay más. */
export const JobListSchema = z
  .object({
    jobs: z.array(JobCardSchema),
    next: z.string().optional(),
    /** Solo en las recomendadas: sin perfil no se sabe a qué se dedica la persona. */
    needsProfile: z.literal(true).optional(),
    /** Solo en las recomendadas: hay ofertas, pero ninguna encaja con el perfil. */
    noMatch: z.literal(true).optional(),
  })
  .strict();
export type JobList = z.infer<typeof JobListSchema>;

/** Filtros de búsqueda (TRA-05). `minSalaryCents` compara con el máximo de la banda anual. */
export const JobQuerySchema = z
  .object({
    q: z.string().trim().max(40).optional(),
    category: JobCategorySchema.optional(),
    province: JobProvinceSchema.optional(),
    schedule: JobScheduleSchema.optional(),
    contract: JobContractSchema.optional(),
    /** Turnos sueltos de ese día (TRA-24). */
    shiftDate: IsoDateSchema.optional(),
    minSalaryCents: z.coerce.number().int().min(0).max(SALARY_MAX_CENTS).optional(),
    company: IdSchema.optional(),
  })
  .strict();
export type JobQuery = z.infer<typeof JobQuerySchema>;

/**
 * Lo que se pide al servidor: la búsqueda y, si no es la primera página, desde dónde sigue. Los turnos
 * salen por su día; con `order`, lo último publicado delante, como al abrir una alerta.
 */
export const JobSearchSchema = JobQuerySchema.extend({
  after: IdSchema.optional(),
  order: z.literal('recientes').optional(),
}).strict();
export type JobSearch = z.infer<typeof JobSearchSchema>;

export const JobCreateSchema = z
  .object({
    title: short(JOB_TITLE_MAX),
    description: short(JOB_DESCRIPTION_MAX),
    category: JobCategorySchema,
    province: JobProvinceSchema,
    schedule: JobScheduleSchema,
    contract: JobContractSchema,
    /** Obligatorio en un turno suelto; en el resto se ignora. */
    shiftDate: IsoDateSchema.nullable().optional(),
    /** Hora, duración y lugar del turno; la primera app no los manda. */
    shiftPlan: z
      .object({
        startsAt: ShiftTimeSchema,
        hours: z.number().int().min(1).max(SHIFT_HOURS_MAX),
        place: longText(SHIFT_PLACE_MAX),
      })
      .strict()
      .optional(),
    salary: z
      .object({ ...SalaryFields, agreement: visibleText(120, JOB_AGREEMENT_MIN) })
      .strict()
      .refine((salary) => salary.maxCents >= salary.minCents, { path: ['maxCents'] }),
    skills: z.array(SkillSchema).max(JOB_SKILLS_MAX),
    questions: z.array(JobQuestionInputSchema).max(JOB_QUESTIONS_MAX),
  })
  .strict()
  // Un turno suelto tiene día y se paga por horas; lo demás, al año.
  .refine((job) => job.contract !== 'turno' || Boolean(job.shiftDate), { path: ['shiftDate'] })
  .refine((job) => (job.contract === 'turno') === (job.salary.period === 'hora'), {
    path: ['salary', 'period'],
  })
  .refine((job) => job.salary.period !== 'hora' || job.salary.maxCents <= HOURLY_MAX_CENTS, {
    path: ['salary', 'maxCents'],
  });
export type JobCreate = z.infer<typeof JobCreateSchema>;

/* ---------- Perfil profesional (TRA-01, TRA-03) ---------- */

export const PROFILE_ITEMS_MAX = 10;
export const PROFILE_SKILLS_MAX = 20;
export const LANGUAGE_LEVELS = ['basico', 'intermedio', 'avanzado', 'nativo'] as const;
export const AVAILABILITIES = ['inmediata', 'quince-dias', 'un-mes', 'no-disponible'] as const;

const YearSchema = z.number().int().min(1950).max(2100);
const PeriodFields = { fromYear: YearSchema, toYear: YearSchema.nullable() };

export const ExperienceSchema = z
  .object({ role: short(80), company: short(COMPANY_NAME_MAX), ...PeriodFields })
  .strict();
export const EducationSchema = z
  .object({ title: short(80), school: short(SCHOOL_NAME_MAX), ...PeriodFields })
  .strict();
export const LanguageSchema = z
  .object({ name: short(30), level: z.enum(LANGUAGE_LEVELS) })
  .strict();

export const WorkProfileInputSchema = z
  .object({
    name: short(60),
    headline: short(100),
    about: longText(600),
    province: JobProvinceSchema,
    experience: z.array(ExperienceSchema).max(PROFILE_ITEMS_MAX),
    education: z.array(EducationSchema).max(PROFILE_ITEMS_MAX),
    skills: z.array(SkillSchema).max(PROFILE_SKILLS_MAX),
    languages: z.array(LanguageSchema).max(PROFILE_ITEMS_MAX),
    availability: z.enum(AVAILABILITIES),
    /** Señal visible para las empresas de que buscas empleo (TRA-03). */
    openToWork: z.boolean(),
  })
  .strict();
export type WorkProfileInput = z.infer<typeof WorkProfileInputSchema>;
export const WorkProfileSchema = WorkProfileInputSchema;
export type WorkProfile = WorkProfileInput;
export type Experience = z.infer<typeof ExperienceSchema>;
export type Education = z.infer<typeof EducationSchema>;
export type Language = z.infer<typeof LanguageSchema>;

/** `profile` es `null` hasta que la persona lo crea. */
export const WorkProfileStateSchema = z
  .object({
    profile: WorkProfileSchema.nullable(),
    /** Cómo la valoran las empresas donde ha trabajado: lo ven aquellas en las que se inscribe. */
    workRating: RatingSummarySchema.optional(),
  })
  .strict();
export type WorkProfileState = z.infer<typeof WorkProfileStateSchema>;

/* ---------- Candidaturas (TRA-10, TRA-12, TRA-15) ---------- */

export const ApplicationAnswerSchema = z
  .object({ questionId: IdSchema, answer: short(ANSWER_MAX) })
  .strict();

export const ApplicationCreateSchema = z
  .object({
    coverLetter: longText(COVER_LETTER_MAX),
    answers: z.array(ApplicationAnswerSchema).max(JOB_QUESTIONS_MAX),
  })
  .strict();
export type ApplicationCreate = z.infer<typeof ApplicationCreateSchema>;

export const ApplicationSchema = z
  .object({
    id: IdSchema,
    job: JobCardSchema,
    status: ApplicationStatusSchema,
    /** Ya hay contrato firmado por las dos partes: la candidatura acabó en contratación. */
    hired: z.boolean(),
    /** La empresa ha enviado el contrato y falta la firma de la persona. */
    toSign: z.literal(true).optional(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type Application = z.infer<typeof ApplicationSchema>;
export const ApplicationListSchema = z
  .object({ applications: z.array(ApplicationSchema), next: RankedCursorSchema.optional() })
  .strict();
export type ApplicationList = z.infer<typeof ApplicationListSchema>;

/** Lo que la persona envió al inscribirse: antes de una entrevista conviene volver a leerlo. */
export const SentApplicationSchema = z
  .object({
    coverLetter: z.string(),
    answers: z.array(z.object({ question: z.string(), answer: z.string() }).strict()),
  })
  .strict();
export type SentApplication = z.infer<typeof SentApplicationSchema>;

/* ---------- Alertas (TRA-13) ---------- */

export const JOB_ALERTS_MAX = 10;
/** A partir de aquí ya no se cuentan una a una: «más de 99». */
export const FRESH_MAX = 100;
export const JobAlertSchema = z
  .object({
    id: IdSchema,
    query: JobQuerySchema,
    /** Ofertas publicadas desde la última vez que se abrió la alerta, contadas hasta `FRESH_MAX`. */
    fresh: z.number().int(),
  })
  .strict();
export type JobAlert = z.infer<typeof JobAlertSchema>;
export const JobAlertListSchema = z.object({ alerts: z.array(JobAlertSchema) }).strict();
export type JobAlertList = z.infer<typeof JobAlertListSchema>;

/* ---------- Ofertas fraudulentas (TRA-36) ---------- */

export const JobReportSchema = z.object({ reason: z.enum(JOB_REPORT_REASONS) }).strict();
export type JobReport = z.infer<typeof JobReportSchema>;
export type JobReportReason = JobReport['reason'];
/** Denuncias distintas que retiran una oferta hasta que alguien de LUMEN la revise. */
export const JOB_REPORTS_TO_HIDE = 3;

/* ---------- Empresa (TRA-16, TRA-22, EMP-01, EMP-08) ---------- */

export const COMPANY_ROLES = ['propietario', 'gestor', 'empleado'] as const;
export const CompanyRoleSchema = z.enum(COMPANY_ROLES);
export type CompanyRole = z.infer<typeof CompanyRoleSchema>;

export const CompanyCreateSchema = z
  .object({
    name: short(COMPANY_NAME_MAX),
    sector: JobCategorySchema,
    city: short(60),
    description: longText(600),
  })
  .strict();
export type CompanyCreate = z.infer<typeof CompanyCreateSchema>;

/** Enlaza la empresa con un restaurante propio de Comida, o lo desenlaza con `null` (TRA-29). */
export const CompanyVenueSchema = z.object({ restaurantId: IdSchema.nullable() }).strict();
export type CompanyVenue = z.infer<typeof CompanyVenueSchema>;

export const CompanySchema = CompanyCardSchema.extend({
  description: z.string(),
  /** Media de las valoraciones de quienes han trabajado allí (TRA-28). */
  rating: RatingSummarySchema.nullable(),
  jobs: z.array(JobCardSchema),
}).strict();
export type Company = z.infer<typeof CompanySchema>;

/** Mi empresa, con mi rol en ella. */
export const MyCompanySchema = CompanyCardSchema.extend({
  description: z.string(),
  /** Restaurante de Comida enlazado: sus ofertas salen en su ficha (TRA-29). */
  restaurantId: IdSchema.nullable(),
  role: CompanyRoleSchema,
  /** Quien responde de ella se la ofrece: pasa a ser suya si acepta. */
  offered: z.literal(true).optional(),
  /** Nadie de fuera la ve ahora: quien responde de ella tiene la cuenta con una medida o congelada. */
  unseen: z.literal(true).optional(),
  /** Lo que espera a quien la gestiona: turnos ya pasados sin pagar y candidaturas sin abrir. */
  pending: z.object({ unpaid: z.number().int(), applicants: z.number().int() }).strict().optional(),
}).strict();
export type MyCompany = z.infer<typeof MyCompanySchema>;
export const MyCompanyListSchema = z.object({ companies: z.array(MyCompanySchema) }).strict();
export type MyCompanyList = z.infer<typeof MyCompanyListSchema>;

/** Candidatura vista por la empresa: el perfil profesional y lo que contestó. */
export const ApplicantSchema = z
  .object({
    id: IdSchema,
    status: ApplicationStatusSchema,
    createdAt: IsoDateTimeSchema,
    profile: WorkProfileSchema,
    coverLetter: z.string(),
    answers: z.array(z.object({ question: z.string(), answer: z.string() }).strict()),
    /** Media de las valoraciones que le han puesto otras empresas (TRA-28). */
    rating: RatingSummarySchema.nullable(),
    /**
     * Cuenta con la que abrir el chat en modo Trabajo (TRA-14). Solo si la empresa ya la ha pasado
     * a «en proceso» o «finalista»: a quien no se ha seleccionado no se le puede escribir.
     */
    chatWith: IdSchema.nullable(),
    /** `true` si ya se le ha enviado contrato por esta candidatura. */
    contracted: z.boolean(),
    /** La persona ya firmó: es una contratación y su candidatura no se mueve. */
    hired: z.literal(true).optional(),
    /** Turnos o puestos que ya ha hecho en esta empresa. */
    workedBefore: z.number().int().optional(),
    /** Es la candidatura de quien mira, que entró en el equipo después: no decide sobre ella. */
    own: z.literal(true).optional(),
    /** Su cuenta tiene una medida: solo queda el nombre, y lo único que se puede hacer es descartarla. */
    away: z.literal(true).optional(),
  })
  .strict();
export type Applicant = z.infer<typeof ApplicantSchema>;
/** Cómo ve la empresa las candidaturas: al abrirlas, las enviadas pasan a vistas. */
export const APPLICANT_GROUPS = [
  'vista',
  'en-proceso',
  'finalista',
  'contratada',
  'descartada',
] as const;
const ApplicantGroupSchema = z.enum(APPLICANT_GROUPS);
export type ApplicantGroup = z.infer<typeof ApplicantGroupSchema>;
export const ApplicantListSchema = z
  .object({
    applicants: z.array(ApplicantSchema),
    next: RankedCursorSchema.optional(),
    /** Cuántas hay en cada grupo, sin contar el filtro. */
    totals: z.record(ApplicantGroupSchema, z.number().int()).optional(),
  })
  .strict();
export type ApplicantList = z.infer<typeof ApplicantListSchema>;
export const ApplicantQuerySchema = RankedPageQuerySchema.extend({
  status: ApplicantGroupSchema.optional(),
}).strict();
export type ApplicantQuery = z.infer<typeof ApplicantQuerySchema>;

/** La empresa no puede devolver una candidatura a «enviada». */
export const ApplicationStatusUpdateSchema = z
  .object({ status: ApplicationStatusSchema.exclude(['enviada']) })
  .strict();
export type ApplicationStatusUpdate = z.infer<typeof ApplicationStatusUpdateSchema>;

/** Personas que pueden actuar por una empresa, además de quien la creó (EMP-01). */
export const COMPANY_MEMBERS_MAX = 20;
/** Roles que el propietario puede dar; el de propietario no se da ni se quita. */
export const INVITABLE_ROLES = ['gestor', 'empleado'] as const;
export const CompanyMemberSchema = z
  .object({
    accountId: IdSchema,
    /**
     * El nombre de su perfil profesional. En una invitación sin aceptar, el usuario que se escribió:
     * el nombre no se enseña a quien aún no ha dicho que sí.
     */
    name: z.string(),
    role: CompanyRoleSchema,
    /** Solo en las invitaciones que la persona aún no ha aceptado. */
    pending: z.literal(true).optional(),
    /** Se le ha ofrecido la empresa y aún no ha contestado. */
    offered: z.literal(true).optional(),
  })
  .strict();
export type CompanyMember = z.infer<typeof CompanyMemberSchema>;
export const CompanyMemberListSchema = z.object({ members: z.array(CompanyMemberSchema) }).strict();
export type CompanyMemberList = z.infer<typeof CompanyMemberListSchema>;
export const CompanyMemberAddSchema = z
  .object({ username: UsernameSchema, role: z.enum(INVITABLE_ROLES) })
  .strict();
/** A quién se ofrece la empresa: alguien de su equipo que ya la gestiona. */
export const CompanyOwnerSchema = z.object({ accountId: IdSchema }).strict();
export type CompanyOwner = z.infer<typeof CompanyOwnerSchema>;
export type CompanyMemberAdd = z.infer<typeof CompanyMemberAddSchema>;
export const CompanyMemberRoleSchema = CompanyMemberAddSchema.pick({ role: true });
export type CompanyMemberRole = z.infer<typeof CompanyMemberRoleSchema>;

/** Registro de quién hizo qué en la empresa (EMP-08). No guarda datos de candidatos. */
export const COMPANY_ACTIONS = [
  'empresa-creada',
  'oferta-publicada',
  'oferta-cerrada',
  'candidatura-actualizada',
  'contrato-enviado',
  'contrato-firmado',
  'turno-pagado',
  'miembro-invitado',
  'invitacion-rechazada',
  'miembro-anadido',
  'miembro-quitado',
  'contrato-rechazado',
  'contrato-anulado',
  'oferta-retirada',
  'propiedad-heredada',
  'restaurante-enlazado',
  'restaurante-desenlazado',
  'empresa-editada',
  'oferta-editada',
  'oferta-reabierta',
  'propiedad-traspasada',
  'anulacion-pedida',
  'anulacion-aceptada',
  'contrato-renunciado',
  'invitacion-cancelada',
  'candidatura-en-proceso',
  'candidatura-finalista',
  'candidatura-descartada',
  'rol-gestor',
  'rol-empleado',
] as const;
/** Los apuntes que entiende la primera app repartida: con uno que no conoce, no abre el registro. */
export const FIRST_COMPANY_ACTIONS: readonly string[] = COMPANY_ACTIONS.slice(
  0,
  COMPANY_ACTIONS.indexOf('contrato-rechazado'),
);
/** Partes de una oferta que se pueden corregir. */
export const JOB_CHANGES = [
  'puesto',
  'descripcion',
  'sueldo',
  'horario',
  'provincia',
  'preguntas',
] as const;
export type JobChange = (typeof JOB_CHANGES)[number];
export const CompanyActivitySchema = z
  .object({
    id: IdSchema,
    action: z.enum(COMPANY_ACTIONS),
    actorName: z.string(),
    subject: z.string(),
    /** Qué partes cambiaron, cuando el apunte es de una oferta corregida. */
    changed: z.array(z.enum(JOB_CHANGES)).optional(),
    at: IsoDateTimeSchema,
  })
  .strict();
export type CompanyActivity = z.infer<typeof CompanyActivitySchema>;
export const CompanyActivityQuerySchema = z.object({ after: IdSchema.optional() }).strict();
export type CompanyActivityQuery = z.infer<typeof CompanyActivityQuerySchema>;
export const CompanyActivityListSchema = z
  .object({
    activity: z.array(CompanyActivitySchema),
    /** Hay más apuntes: se piden con este `after`. */
    next: IdSchema.optional(),
  })
  .strict();
export type CompanyActivityList = z.infer<typeof CompanyActivityListSchema>;

/** Analítica de una empresa (EMP-03): totales, nunca datos de una candidatura concreta. */
export const CompanyStatsSchema = z
  .object({
    openJobs: z.number().int().nonnegative(),
    applications: z.number().int().nonnegative(),
    contractsSigned: z.number().int().nonnegative(),
    /** Lo pagado por turnos a través de la Cartera. */
    paidCents: z.number().int().nonnegative(),
    rating: RatingSummarySchema.nullable(),
  })
  .strict();
export type CompanyStats = z.infer<typeof CompanyStatsSchema>;

/* ---------- Contrato, pago del turno y valoraciones (TRA-24, 26, 27, 28) ---------- */

export const CONTRACT_TERMS_MAX = 1000;

const DaySchema = z.iso.date();

/**
 * Lo que las respuestas de Trabajo han ido ganando después de la primera app repartida, que rechaza
 * lo que no conoce: el servidor no se lo manda.
 */
export const TRABAJO_LATER_FIELDS = [
  'away',
  'companyGone',
  'unopened',
  'needsProfile',
  'noMatch',
  'shiftPlan',
  'signed',
  'hires',
  'underReview',
  'next',
  'unseen',
  'own',
  'cancelled',
  'releaseAskedAt',
  'expired',
  'needsAccount',
  'workerGone',
  'changed',
  'removed',
  'reportedFor',
  'workRating',
  'jobContract',
  'endsOn',
  'clash',
  'pending',
  'workedBefore',
  'totals',
  'toSign',
  'stale',
  'belowMinimum',
  'expiresOn',
  'offered',
  'workedHours',
  'askedHours',
] as const;

/** Las horas que de verdad se trabajaron en un turno: se pagan si las dos partes dicen las mismas. */
export const WorkedHoursSchema = z
  .object({ hours: z.number().int().min(1).max(SHIFT_HOURS_MAX) })
  .strict();
export type WorkedHours = z.infer<typeof WorkedHoursSchema>;

/** Lo que la empresa propone a una persona finalista. En un turno suelto, las horas son obligatorias. */
export const ContractOfferSchema = z
  .object({
    startsOn: DaySchema,
    hours: z.number().int().min(1).max(SHIFT_HOURS_MAX).nullable(),
    /** Hasta cuándo, en un puesto temporal; la primera app no lo manda. */
    endsOn: DaySchema.optional(),
    terms: longText(CONTRACT_TERMS_MAX),
  })
  .strict();
export type ContractOffer = z.infer<typeof ContractOfferSchema>;

export const CONTRACT_SIDES = ['trabajador', 'empresa'] as const;
export const ContractSideSchema = z.enum(CONTRACT_SIDES);
export type ContractSide = z.infer<typeof ContractSideSchema>;

export const WorkContractSchema = z
  .object({
    id: IdSchema,
    /** Desde qué lado lo ve quien pregunta. */
    side: ContractSideSchema,
    jobTitle: z.string(),
    companyId: IdSchema,
    companyName: z.string(),
    workerName: z.string(),
    /** Retribución acordada: la cifra baja de la banda de la oferta, bruta. */
    payCents: z.number().int(),
    period: SalaryPeriodSchema,
    agreement: z.string(),
    hours: z.number().int().nullable(),
    /** Las que se acordaron después, si no fueron las firmadas. */
    workedHours: z.number().int().optional(),
    /** Las que propone una parte y la otra aún no ha aceptado: mientras, no se paga. */
    askedHours: z.object({ hours: z.number().int(), by: ContractSideSchema }).strict().optional(),
    /** Lo que se paga por el turno entero; `null` si no es un turno suelto. */
    totalCents: z.number().int().nullable(),
    startsOn: DaySchema,
    /** Si es fijo, temporal o un turno, y hasta cuándo; los primeros contratos no lo llevan. */
    jobContract: JobContractSchema.optional(),
    endsOn: DaySchema.optional(),
    terms: z.string(),
    companySignedAt: IsoDateTimeSchema,
    workerSignedAt: IsoDateTimeSchema.nullable(),
    paidAt: IsoDateTimeSchema.nullable(),
    /** Sin efecto y por quién: rechazado, anulado, o dejado de acuerdo después de firmarse. */
    cancelled: z.object({ at: IsoDateTimeSchema, by: ContractSideSchema }).strict().optional(),
    /** Estrellas que he puesto yo a la otra parte, si ya he valorado. */
    myRating: z.number().int().nullable(),
    /** Hora y lugar del turno, copiados de la oferta. */
    shiftPlan: ShiftPlanSchema.optional(),
    /** La empresa pidió dejar sin efecto el contrato ya firmado: decide, o decidió, la persona. */
    releaseAskedAt: IsoDateTimeSchema.optional(),
    /** Nadie lo firmó antes del día en que empezaba: ya no se puede. */
    expired: z.literal(true).optional(),
    /** Turno por cobrar de quien aún no tiene cuenta en Banco: sin ella no le pueden pagar. */
    needsAccount: z.literal(true).optional(),
    /** La empresa cerró en LUMEN sin pagarlo: por aquí ya no se va a cobrar. */
    companyGone: z.literal(true).optional(),
    /** La persona contratada ya no tiene cuenta en LUMEN. */
    workerGone: z.literal(true).optional(),
  })
  .strict();
export type WorkContract = z.infer<typeof WorkContractSchema>;

/** Turnos sin pagar que hay que mirar antes de borrar la cuenta. */
export const WorkSettlementSchema = z
  .object({
    /** Los que deben las empresas de las que responde. */
    toPay: z.array(WorkContractSchema),
    /** Los que deben, pero esperan a que la otra persona abra su cuenta en Banco. */
    toWait: z.array(WorkContractSchema),
    /** Los que le deben a ella: sin cuenta ya no se le pueden pagar por LUMEN. */
    toCollect: z.array(WorkContractSchema),
  })
  .strict();
export type WorkSettlement = z.infer<typeof WorkSettlementSchema>;
export const WorkContractListSchema = z
  .object({ contracts: z.array(WorkContractSchema), next: RankedCursorSchema.optional() })
  .strict();
export type WorkContractList = z.infer<typeof WorkContractListSchema>;

export const ShiftPaymentSchema = z.object({ idempotencyKey: IdempotencyKeySchema }).strict();
export type ShiftPayment = z.infer<typeof ShiftPaymentSchema>;

export const WorkRatingSchema = z
  .object({
    stars: z.number().int().min(1).max(5),
    /** Lo manda la primera app; no se guarda: nadie lo leía. */
    comment: z.string().optional(),
  })
  .strict();
export type WorkRating = z.infer<typeof WorkRatingSchema>;

/* ---------- CV y cartas de presentación (TRA-02) ---------- */

export const COVER_LETTERS_MAX = 5;
export const COVER_LETTER_TITLE_MAX = 40;

/** Una carta guardada para reutilizarla al inscribirse. */
export const CoverLetterInputSchema = z
  .object({
    title: visibleText(COVER_LETTER_TITLE_MAX),
    text: visibleText(COVER_LETTER_MAX),
  })
  .strict();
export type CoverLetterInput = z.infer<typeof CoverLetterInputSchema>;
/** La respuesta no repite la limpieza de la entrada: una carta ya guardada siempre se puede leer. */
export const CoverLetterSchema = z
  .object({ id: IdSchema, title: z.string(), text: z.string() })
  .strict();
export type CoverLetter = z.infer<typeof CoverLetterSchema>;
export const CoverLetterListSchema = z.object({ letters: z.array(CoverLetterSchema) }).strict();
export type CoverLetterList = z.infer<typeof CoverLetterListSchema>;

export const CvQuerySchema = z.object({ lang: LocaleSchema.default('es') }).strict();
export type CvQuery = z.infer<typeof CvQuerySchema>;

/** El CV en PDF hecho por el servidor a partir del perfil, listo para guardar o compartir. */
export const CvDocumentSchema = z.object({ fileName: z.string(), base64: z.string() }).strict();
export type CvDocument = z.infer<typeof CvDocumentSchema>;
