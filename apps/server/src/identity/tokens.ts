export const IDENTITY = Symbol('IDENTITY');
/** Acciones que borran los datos de otros módulos al borrar la cuenta (NUC-24). */
export const ACCOUNT_PURGERS = Symbol('ACCOUNT_PURGERS');
export type AccountPurger = (accountId: string) => Promise<void>;
/** Acciones de otros módulos al bloquear a alguien: romper relaciones (NUC-19). */
export const BLOCK_LISTENERS = Symbol('BLOCK_LISTENERS');
export type BlockListener = (blockerId: string, blockedId: string) => Promise<void>;
