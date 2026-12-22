import {
  ApplicantListSchema,
  ApplicationListSchema,
  ApplicationSchema,
  CompanyActivityListSchema,
  CompanySchema,
  JobAlertListSchema,
  JobAlertSchema,
  JobListSchema,
  JobSchema,
  MyCompanyListSchema,
  MyCompanySchema,
  WorkProfileSchema,
  WorkProfileStateSchema,
  type ApplicationCreate,
  type ApplicationStatusUpdate,
  type CompanyCreate,
  type JobCreate,
  type JobQuery,
  type JobReport,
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
  saveProfile: (body: WorkProfileInput) =>
    authedRequest(`${BASE}/profile`, { method: 'PUT', body, schema: WorkProfileSchema }),
  jobs: (query: JobQuery) =>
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
  applications: () => authedRequest(`${BASE}/applications`, { schema: ApplicationListSchema }),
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
  company: (companyId: string) =>
    authedRequest(`${BASE}/companies/${id(companyId)}`, { schema: CompanySchema }),

  myCompanies: () => authedRequest(`${EMPLOYER}/companies`, { schema: MyCompanyListSchema }),
  createCompany: (body: CompanyCreate) =>
    authedRequest(`${EMPLOYER}/companies`, { method: 'POST', body, schema: MyCompanySchema }),
  companyJobs: (companyId: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/jobs`, { schema: JobListSchema }),
  publish: (companyId: string, body: JobCreate) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/jobs`, {
      method: 'POST',
      body,
      schema: JobSchema,
    }),
  activity: (companyId: string) =>
    authedRequest(`${EMPLOYER}/companies/${id(companyId)}/activity`, {
      schema: CompanyActivityListSchema,
    }),
  closeJob: (jobId: string) =>
    authedRequest(`${EMPLOYER}/jobs/${id(jobId)}/closing`, { method: 'POST' }),
  applicants: (jobId: string) =>
    authedRequest(`${EMPLOYER}/jobs/${id(jobId)}/applicants`, { schema: ApplicantListSchema }),
  setStatus: (applicationId: string, body: ApplicationStatusUpdate) =>
    authedRequest(`${EMPLOYER}/applications/${id(applicationId)}/status`, { method: 'PUT', body }),
};
