import { HashtagSchema, IdSchema } from '@lumen/contracts';
import { applyDecorators, Controller, Param } from '@nestjs/common';
import { PillarRoute } from '../security/decorators';
import { ZodPipe } from '../security/validation';

/** Límite de peticiones por hora para `@Throttle`. */
export const perHour = (limit: number) => ({ default: { limit, ttl: 3_600_000 } });

/** Parámetro de ruta validado como identificador. */
export const IdParam = (name: string) => Param(name, new ZodPipe(IdSchema));

/** Etiqueta de la ruta, normalizada (sin # y en minúsculas). */
export const TagParam = () => Param('tag', new ZodPipe(HashtagSchema));

/** Controlador de rutas `v1/social`, que solo existen con el pilar Social encendido. */
export const SocialRoutes = () => applyDecorators(Controller('v1/social'), PillarRoute('social'));
