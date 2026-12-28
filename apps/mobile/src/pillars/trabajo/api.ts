import {
  CompanyMemberListSchema,
  type CompanyMemberAdd,
  type CompanyMemberRole,
  ApplicantListSchema,
  type ApplicantQuery,
  ApplicationListSchema,
  ApplicationSchema,
  CompanyActivityListSchema,
  CompanyStatsSchema,
  CompanySchema,
  CoverLetterListSchema,
  CoverLetterSchema,
  CvDocumentSchema,
  JobAlertListSchema,
  JobAlertSchema,
  JobListSchema,
  JobSchema,
  MyCompanyListSchema,
  SentApplicationSchema,
  MyCompanySchema,
  WorkContractListSchema,
  WorkContractSchema,
  WorkSettlementSchema,
  WorkProfileSchema,
  WorkProfileStateSchema,
  type ApplicationCreate,
  type ApplicationStatusUpdate,
  type CompanyCreate,
  type ContractOffer,
  type CoverLetterInput,
  type Locale,
  type ShiftPayment,
  type WorkRating,
  type JobCreate,
  type JobQuery,
  type JobReport,
  type JobSearch,
  type WorkProfileInput,
} from '@lumen/contracts';
import { ApiError } from '@/api/client';
import { toQuery } from '@/api/query';
import { authedRequest } from '@/state/session';

const BASE = '/v1/trabajo';
const EMPLOYER = `${BASE}/employer`;
const id = encodeURIComponent;

/** Quitar algo que ya no está es haberlo quitado: la primera respuesta se perdió por el camino. */
const remove = (path: string) =>
  authedRequest(path, { method: 'DELETE' }).catch((error: unknown) => {
    if (!(error instanceof ApiError) || error.code !== 'NOT_FOUND') throw error;
  });

/** Perfil profesional, ofertas, candidaturas, alertas y el lado de la empresa. */
export const trabajoApi = {
  profile: () => authedRequest(`${BASE}/profile`, { schema: WorkProfileStateSchema }),
  /** Si no se sabe, que sí: ya lo dirá el servidor al enviar. */
  hasProfile: () =>
    trabajoApi.profile().then(
      (state) => Boolean(state.profile),
      () => true,
    ),
  saveProfile: (body: WorkProfileInput) =>
    authedRequest(`${BASE}/profile`, { method: 'PUT', body, schema: WorkProfileSchema }),
  jobs: (query: JobSearch) =>
    authedRequest(`${BASE}/jobs${toQuery(query)}`, { schema: JobListSchema }),
  recommended: () => authedRequest(`${BASE}/jobs/recommended`, { schema: JobListSchema }),
  job: (jobId: string) => authedRequest(`${BASE}/jobs/${id(jobId)}`, { schema: JobSchema }),
  apply: (jobId: string, body: ApplicationCreate) =>
    authedRequest(`${BASE}/jobs/${id(jobId)}/applications`, {
      method: 'POST',
      body,
      schema: ApplicationSchema,
    }),
  report: (jobId: string, body: JobReport) =>
    authedRequest(`${BASE}/jobs/${id(jobId)}/reports`, { method: 'POST', body }),
  reportCompany: (companyId: string, body: JobReport) =>
    authedRequest(`${BASE}/companies/${id(companyId)}/reports`, { method: 'POST', body }),
  applications: (after?: string) =>
    authedRequest(`${BASE}/applications${toQuery({ after })}`, { schema: ApplicationListSchema }),
  sentApplication: (applicationId: string) =>
    authedRequest(`${BASE}/applications/${id(applicationId)}`, { schema: SentApplicationSchema }),
  withdraw: (applicationId: string) => remove(`${BASE}/applications/${id(applicationId)}`),
  alerts: () => authedRequest(`${BASE}/alerts`, { schema: JobAlertListSchema }),
  saveAlert: (body: JobQuery) =>
    authedRequest(`${BASE}/alerts`, { method: 'POST', body, schema: JobAlertSchema }),
  openAlert: (alertId: string) =>
    authedRequest(`${BASE}/alerts/${id(alertId)}/opening`, {
      method: 'POST',
      schema: JobListSchema,
    }),
  deleteAlert: (alertId: string) => remove(`${BASE}/alerts/${id(alertId)}`),
  cv: (lang: Locale) =>
    authedRequest(`${BASE}/profile/cv${toQuery({ lang })}`, { schema: CvDocumentSchema }),
  letters: () => authedRequest(`${BASE}/letters`, { schema: CoverLetterListSchema }),
  addLetter: (body: CoverLetterInput) =>
    authedRequest(`${BASE}/letters`, { method: 'POST', body, schema: CoverLetterSchema }),
  deleteLetter: (letterId: string) => remove(`${BASE}/letters/${id(letterId)}`),
  company: (companyId: string) =>
    authedRequest(`${BASE}/companies/${id(companyId)}`, { schema: CompanySchema }),
  contracts: (after?: string) =>
    authedRequest(`${BASE}/contracts${toQuery({ after })}`, { schema: WorkContractListSchema }),
  settlement: () => authedRequest(`${BASE}/settlement`, { schema: WorkSettlementSchema }),
  sign: (contractId: string) =>
    authedRequest(`${BASE}/contracts/${id(contractId)}/signature`, {
      method: 'POST',
      schema: WorkContractSchema,
    }),
  /** Dejar un contrato sin efecto; firmado, la empresa solo lo pide y decide la persona. */
  cancelContract: (contractId: string) =>
    authedRequest(`${BASE}/contracts/${id(contractId)}/cancellation`, {
      method: 'POST',
      schema: WorkContractSchema,
    }),
  /** Propone otras horas o, si son las que propone la otra parte, las acepta. */
  agreeHours: (contractId: string, hours: number) =>
    authedRequest(`${BASE}/contracts/${id(contractId)}/hours`, {
      method: 'PUT',
      body: { hours },
      schema: WorkContractSchema,
    }),
  rate: (contractId: string, body: WorkRating) =>
    authedRequest(`${BASE}/contracts/${id(contractId)}/ratings`, {
      method: 'POST',
      body,
      schema: WorkContractSchema,
    }),

  restaurantJobs: (restaurantId: string) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}/jobs`, { schema: JobListSchema }),
  setRestaurant: (companyId: string, restaurantId: string | null) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/restaurant`, {
      method: 'PUT',
      body: { restaurantId },
    }),
  members: (companyId: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/members`, {
      schema: CompanyMemberListSchema,
    }),
  addMember: (companyId: string, body: CompanyMemberAdd) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/members`, { method: 'POST', body }),
  setRole: (companyId: string, accountId: string, body: CompanyMemberRole) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/members/${id(accountId)}`, {
      method: 'PUT',
      body,
    }),
  removeMember: (companyId: string, accountId: string) =>
    remove(`${EMPLOYER}/companies/${id(companyId)}/members/${id(accountId)}`),
  myCompanies: () => authedRequest(`${EMPLOYER}/companies`, { schema: MyCompanyListSchema }),
  invitations: () => authedRequest(`${EMPLOYER}/invitations`, { schema: MyCompanyListSchema }),
  answerInvitation: (companyId: string, accept: boolean) => {
    const path = `${EMPLOYER}/invitations/${id(companyId)}`;
    return accept ? authedRequest(path, { method: 'POST' }) : remove(path);
  },
  createCompany: (body: CompanyCreate) =>
    authedRequest(`${EMPLOYER}/companies`, { method: 'POST', body, schema: MyCompanySchema }),
  updateCompany: (companyId: string, body: CompanyCreate) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}`, {
      method: 'PUT',
      body,
      schema: MyCompanySchema,
    }),
  /** Ofrece la empresa a otra persona que la gestiona: es suya cuando acepta. */
  offerCompany: (companyId: string, accountId: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/owner`, {
      method: 'PUT',
      body: { accountId },
    }),
  answerOffer: (companyId: string, accept: boolean) => {
    const path = `${EMPLOYER}/companies/${id(companyId)}/owner`;
    return accept ? authedRequest(path, { method: 'POST' }) : remove(path);
  },
  companyJobs: (companyId: string, after?: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/jobs${toQuery({ after })}`, {
      schema: JobListSchema,
    }),
  publish: (companyId: string, body: JobCreate) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/jobs`, {
      method: 'POST',
      body,
      schema: JobSchema,
    }),
  stats: (companyId: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/stats`, { schema: CompanyStatsSchema }),
  activity: (companyId: string, after?: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/activity${toQuery({ after })}`, {
      schema: CompanyActivityListSchema,
    }),
  updateJob: (jobId: string, body: JobCreate) =>
    authedRequest(`${EMPLOYER}/jobs/${id(jobId)}`, { method: 'PUT', body, schema: JobSchema }),
  reopenJob: (jobId: string) =>
    authedRequest(`${EMPLOYER}/jobs/${id(jobId)}/reopening`, { method: 'POST' }),
  closeJob: (jobId: string) =>
    authedRequest(`${EMPLOYER}/jobs/${id(jobId)}/closing`, { method: 'POST' }),
  applicants: (jobId: string, query: ApplicantQuery = {}) =>
    authedRequest(`${EMPLOYER}/jobs/${id(jobId)}/applicants${toQuery(query)}`, {
      schema: ApplicantListSchema,
    }),
  setStatus: (applicationId: string, body: ApplicationStatusUpdate) =>
    authedRequest(`${EMPLOYER}/applications/${id(applicationId)}/status`, { method: 'PUT', body }),
  offerContract: (applicationId: string, body: ContractOffer) =>
    authedRequest(`${EMPLOYER}/applications/${id(applicationId)}/contract`, {
      method: 'POST',
      body,
      schema: WorkContractSchema,
    }),
  companyContracts: (companyId: string, after?: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/contracts${toQuery({ after })}`, {
      schema: WorkContractListSchema,
    }),
  payShift: (contractId: string, body: ShiftPayment) =>
    authedRequest(`${EMPLOYER}/contracts/${id(contractId)}/payment`, {
      method: 'POST',
      body,
      schema: WorkContractSchema,
    }),
};
