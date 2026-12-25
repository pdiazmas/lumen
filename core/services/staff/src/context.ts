import { LumenError, STAFF_APPROVER_MIN_DAYS } from '@lumen/contracts';
import { deriveSubkey } from '@lumen/crypto';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type StaffDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Clock {
  now(): Date;
}

/** Claves del personal, derivadas de `STAFF_MASTER_KEY` (gestor de secretos). */
export interface StaffKeys {
  /** Huellas de tokens de sesión e invitaciones: nunca se guardan en claro. */
  tokens: Uint8Array;
  /** Seudónimo de las personas en el registro y firma de su cadena. */
  audit: Uint8Array;
}

export function deriveStaffKeys(master: Uint8Array): StaffKeys {
  return {
    tokens: deriveSubkey(master, 1, 'stafftok'),
    audit: deriveSubkey(master, 2, 'staffaud'),
  };
}

export interface StaffContext {
  db: StaffDb;
  clock: Clock;
  keys: StaffKeys;
  /** Dominio del panel interno y orígenes desde los que se usa la llave. */
  webauthn: { rpId: string; rpName: string; origins: string[] };
  /**
   * Doble control (SEG-52): las invitaciones las aprueba otra persona de seguridad y nadie
   * aprueba accesos de quien invitó o le invitó. Apagado hasta que haya esa segunda persona
   * (`STAFF_DUAL_CONTROL`).
   */
  dualControl?: boolean;
}

export const addMinutes = (date: Date, minutes: number) =>
  new Date(date.getTime() + minutes * 60_000);

/**
 * Con doble control, un alta reciente no aprueba nada ni da de baja a nadie de seguridad (SEG-52).
 * Quien arrancó el personal no fue invitado por nadie: no tiene espera.
 */
export function assertSeasoned(
  ctx: StaffContext,
  member: { invitedBy: string | null; createdAt: Date },
): void {
  const since = addMinutes(ctx.clock.now(), -STAFF_APPROVER_MIN_DAYS * 24 * 60);
  if (ctx.dualControl && member.invitedBy !== null && member.createdAt > since)
    throw new LumenError('FORBIDDEN', 'Tiene que hacerlo otra persona de seguridad');
}
