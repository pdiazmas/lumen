import { trabajoApi } from './api';

/** Las listas de Trabajo en la forma que pide `useFocusedList`. */
export const myContracts = async (after?: string) => {
  const { contracts, next } = await trabajoApi.contracts(after);
  return { items: contracts, next };
};

export const contractsOf = async (companyId: string, after?: string) => {
  const { contracts, next } = await trabajoApi.companyContracts(companyId, after);
  return { items: contracts, next };
};

export const jobsOfCompany = async (companyId: string, after?: string) => {
  const { jobs, next } = await trabajoApi.companyJobs(companyId, after);
  return { items: jobs, next };
};
