import type { IdentityVerifier, MessageSender, StoreBilling } from '@lumen/contracts';
import { deriveSubkey } from '@lumen/crypto';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type IdentityDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Claves del módulo, derivadas de una clave maestra que vive en el gestor de secretos (regla 6). */
export interface IdentityKeys {
  /** Huellas para buscar contactos, códigos y tokens sin guardarlos en claro. */
  digest: Uint8Array;
  /** Cifrado de campos sensibles (teléfono, email, pista). */
  field: Uint8Array;
}

export function deriveIdentityKeys(master: Uint8Array): IdentityKeys {
  return {
    digest: deriveSubkey(master, 1, 'identdig'),
    field: deriveSubkey(master, 2, 'identfld'),
  };
}

export interface WebAuthnConfig {
  rpId: string;
  rpName: string;
  origins: string[];
}

export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

/** La cuenta con la que Apple y Google prueban la app: no pueden recibir un código (D-298). */
export interface ReviewerAccess {
  email: string;
  code: string;
}

export interface IdentityContext {
  db: IdentityDb;
  keys: IdentityKeys;
  clock: Clock;
  sender: MessageSender;
  verifier: IdentityVerifier;
  /** Si se puede recuperar la cuenta con el documento: nunca con la verificación simulada a la vista de todos. */
  recoveryOpen: boolean;
  webauthn: WebAuthnConfig;
  /** Tienda que confirma las compras de LUMEN Plus (simulada mientras no haya tiendas). */
  /** `null`: esta edición no vende nada (`sellsPlans`). */
  billing: StoreBilling | null;
  /** Solo mientras las tiendas revisan una versión. */
  reviewer?: ReviewerAccess;
}

export const addSeconds = (date: Date, seconds: number) =>
  new Date(date.getTime() + seconds * 1000);
