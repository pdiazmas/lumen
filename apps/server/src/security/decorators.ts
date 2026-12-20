import { SetMetadata } from '@nestjs/common';
import type { Pillar } from '@lumen/contracts';

export const IS_PUBLIC = 'lumen:public';
export const PILLAR = 'lumen:pillar';
export const ALLOW_FROZEN = 'lumen:allow-frozen';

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
