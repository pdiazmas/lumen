import { SetMetadata } from '@nestjs/common';
import type { Pillar } from '@lumen/contracts';

export const IS_PUBLIC = 'lumen:public';
export const PILLAR = 'lumen:pillar';
export const NEEDED_PILLAR = 'lumen:needed-pillar';
export const PAUSED_WITH = 'lumen:paused-with';
export const WHILE_PAUSED = 'lumen:while-paused';
export const ALLOW_FROZEN = 'lumen:allow-frozen';
export const ALLOW_CLOSED = 'lumen:allow-closed';
export const ALLOW_UNVERIFIED = 'lumen:allow-unverified';
export const CONFIRMED = 'lumen:recently-confirmed';

/**
 * Marca una ruta como pública. Todo lo demás exige autenticación (denegar por defecto, SEC-11).
 * Cada uso debe justificarse en la revisión del PR.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Asigna un controlador a un pilar: si el pilar está apagado, sus rutas no existen (TRV-18). */
export const PillarRoute = (pillar: Pillar) => SetMetadata(PILLAR, pillar);

/**
 * Ruta de un pilar que además usa otro: con Banco en pausa no se cobra tampoco desde Comida, la
 * Tienda o Trabajo (D-184).
 */
export const NeedsPillar = (pillar: Pillar) => SetMetadata(NEEDED_PILLAR, pillar);

/** Se para con otro pilar si está en esta edición; sin él, tiene otra forma de hacerse (D-297). */
export const PausedWith = (pillar: Pillar) => SetMetadata(PAUSED_WITH, pillar);

/**
 * Rutas para salir de un pilar o protegerse en él: siguen con el pilar en pausa, no si no está. Una
 * avería no puede obligar a seguir pagando ni impedir denunciar.
 */
export const WhilePaused = () => SetMetadata(WHILE_PAUSED, true);

/**
 * Rutas que una cuenta congelada puede seguir usando: ver su estado y reactivarla (NUC-25).
 * Todo lo demás responde ACCOUNT_FROZEN.
 */
export const AllowFrozen = () => SetMetadata(ALLOW_FROZEN, true);

/**
 * Rutas que una cuenta cerrada por moderación puede seguir usando: ver el motivo, reclamar,
 * escribir a soporte y llevarse o borrar sus datos. Todo lo demás responde ACCOUNT_CLOSED. Si
 * además está congelada, la ruta tiene que permitir las dos cosas.
 */
export const AllowClosed = () => SetMetadata(ALLOW_CLOSED, true);

/**
 * Rutas de Banco, Citas y Trabajo que funcionan sin la edad verificada (NUC-06): ver el estado
 * propio, empezar el alta (que da su propio error) y retirar lo propio. Todo lo demás la exige.
 */
export const AllowUnverified = () => SetMetadata(ALLOW_UNVERIFIED, true);

/**
 * Acción delicada: pide haber confirmado la identidad hace poco (EST-60). Si no, responde
 * CONFIRMATION_REQUIRED y la app pide el código antes de repetirla. Si solo lo es a veces, `when` lo
 * decide con el cuerpo tal como llega, todavía sin validar.
 */
export const RecentlyConfirmed = (when: ConfirmWhen = () => true) => SetMetadata(CONFIRMED, when);
export type ConfirmWhen = (body: unknown) => boolean;
