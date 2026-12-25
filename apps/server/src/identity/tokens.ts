import type { ExportSection } from '@lumen/contracts';
export const IDENTITY = Symbol('IDENTITY');
/** Acciones que borran los datos de otros módulos al borrar la cuenta (NUC-24). */
export const ACCOUNT_PURGERS = Symbol('ACCOUNT_PURGERS');
/** Las que pueden negar la baja, porque queda dinero o algo por cerrar: van antes que las demás. */
export const ACCOUNT_SETTLERS = Symbol('ACCOUNT_SETTLERS');
export type AccountPurger = (accountId: string) => Promise<void>;
/** Parte de cada módulo en la copia de datos de una cuenta (NUC-17). */
export const ACCOUNT_EXPORTERS = Symbol('ACCOUNT_EXPORTERS');
type Exporter<T> = (accountId: string) => Promise<T>;
/** `account` añade a la parte de la cuenta lo de los servicios comunes (denuncias, soporte). */
export type AccountExporters = Partial<
  Record<Exclude<ExportSection, 'account'>, Exporter<unknown>>
> & {
  account?: Exporter<Record<string, unknown>>;
};
/** Acciones de otros módulos al bloquear a alguien: romper relaciones (NUC-19). */
export const BLOCK_LISTENERS = Symbol('BLOCK_LISTENERS');
export type BlockListener = (blockerId: string, blockedId: string) => Promise<void>;
