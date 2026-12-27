import {
  CompanyMemberListSchema,
  type CompanyMemberAdd,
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
  MyCompanySchema,
  WorkContractListSchema,
  WorkContractSchema,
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
import { toQuery } from '@/api/query';
import { authedRequest } from '@/state/session';

const BASE = '/v1/trabajo';
const EMPLOYER = `${BASE}/employer`;
const id = encodeURIComponent;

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
  withdraw: (applicationId: string) =>
    authedRequest(`${BASE}/applications/${id(applicationId)}`, { method: 'DELETE' }),
  alerts: () => authedRequest(`${BASE}/alerts`, { schema: JobAlertListSchema }),
  saveAlert: (body: JobQuery) =>
    authedRequest(`${BASE}/alerts`, { method: 'POST', body, schema: JobAlertSchema }),
  openAlert: (alertId: string) =>
    authedRequest(`${BASE}/alerts/${id(alertId)}/opening`, {
      method: 'POST',
      schema: JobListSchema,
    }),
  deleteAlert: (alertId: string) =>
    authedRequest(`${BASE}/alerts/${id(alertId)}`, { method: 'DELETE' }),
  cv: (lang: Locale) =>
    authedRequest(`${BASE}/profile/cv${toQuery({ lang })}`, { schema: CvDocumentSchema }),
  letters: () => authedRequest(`${BASE}/letters`, { schema: CoverLetterListSchema }),
  addLetter: (body: CoverLetterInput) =>
    authedRequest(`${BASE}/letters`, { method: 'POST', body, schema: CoverLetterSchema }),
  deleteLetter: (letterId: string) =>
    authedRequest(`${BASE}/letters/${id(letterId)}`, { method: 'DELETE' }),
  company: (companyId: string) =>
    authedRequest(`${BASE}/companies/${id(companyId)}`, { schema: CompanySchema }),
  contracts: (after?: string) =>
    authedRequest(`${BASE}/contracts${toQuery({ after })}`, { schema: WorkContractListSchema }),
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
  removeMember: (companyId: string, accountId: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/members/${id(accountId)}`, {
      method: 'DELETE',
    }),
  myCompanies: () => authedRequest(`${EMPLOYER}/companies`, { schema: MyCompanyListSchema }),
  invitations: () => authedRequest(`${EMPLOYER}/invitations`, { schema: MyCompanyListSchema }),
  answerInvitation: (companyId: string, accept: boolean) =>
    authedRequest(`${EMPLOYER}/invitations/${id(companyId)}`, {
      method: accept ? 'POST' : 'DELETE',
    }),
  createCompany: (body: CompanyCreate) =>
    authedRequest(`${EMPLOYER}/companies`, { method: 'POST', body, schema: MyCompanySchema }),
  updateCompany: (companyId: string, body: CompanyCreate) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}`, {
      method: 'PUT',
      body,
      schema: MyCompanySchema,
    }),
  /** La empresa pasa a otra persona que la gestiona. */
  transfer: (companyId: string, accountId: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/owner`, {
      method: 'PUT',
      body: { accountId },
    }),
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
