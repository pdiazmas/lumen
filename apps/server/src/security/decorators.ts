import { SetMetadata } from '@nestjs/common';
import type { Pillar } from '@lumen/contracts';

export const IS_PUBLIC = 'lumen:public';
export const PILLAR = 'lumen:pillar';
export const ALLOW_FROZEN = 'lumen:allow-frozen';
export const ALLOW_UNVERIFIED = 'lumen:allow-unverified';

/**
 * Marca una ruta como pública. Todo lo demás exige autenticación (denegar por defecto, SEC-11).
 * Cada uso debe justificarse en la revisión del PR.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Asigna un controlador a un pilar: si el pilar está apagado, sus rutas no existen (TRV-18). */
export const PillarRoute = (pillar: Pillar) => SetMetadata(PILLAR, pillar);

/**
 * Rutas que una cuenta congelada puede seguir usando: ver su estado y reactivarla (NUC-25).
 * Todo lo demás responde ACCOUNT_FROZEN.
 */
export const AllowFrozen = () => SetMetadata(ALLOW_FROZEN, true);

/**
 * Rutas de Banco, Citas y Trabajo que funcionan sin la edad verificada (NUC-06): ver el estado
 * propio, empezar el alta (que da su propio error) y retirar lo propio. Todo lo demás la exige.
 */
export const AllowUnverified = () => SetMetadata(ALLOW_UNVERIFIED, true);
