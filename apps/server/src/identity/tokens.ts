export const IDENTITY = Symbol('IDENTITY');
/** Acciones que borran los datos de otros módulos al borrar la cuenta (NUC-24). */
export const ACCOUNT_PURGERS = Symbol('ACCOUNT_PURGERS');
export type AccountPurger = (accountId: string) => Promise<void>;
