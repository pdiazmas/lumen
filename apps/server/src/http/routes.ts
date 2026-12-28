import { IdSchema } from '@lumen/contracts';
import { Param } from '@nestjs/common';
import { byIp } from '../security/throttling';
import { ZodPipe } from '../security/validation';

/** Límite de peticiones por hora para `@Throttle`. */
export const perHour = (limit: number) => ({ default: { limit, ttl: 3_600_000 } });
/** Lo mismo, contado por día. */
export const perDay = (limit: number) => ({ default: { limit, ttl: 86_400_000 } });

/**
 * Lo mismo para rutas sin sesión: cuenta por IP, porque ahí un token inventado en la cabecera
 * abriría un contador nuevo en cada petición.
 */
export const perHourByIp = (limit: number) => ({
  default: { limit, ttl: 3_600_000, getTracker: byIp },
});

/** Parámetro de ruta validado como identificador. */
export const IdParam = (name: string) => Param(name, new ZodPipe(IdSchema));
