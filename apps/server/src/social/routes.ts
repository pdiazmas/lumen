import { HashtagSchema } from '@lumen/contracts';
import { applyDecorators, Controller, Param } from '@nestjs/common';
import { PillarRoute } from '../security/decorators';
import { ZodPipe } from '../security/validation';

/** Etiqueta de la ruta, normalizada (sin # y en minúsculas). */
export const TagParam = () => Param('tag', new ZodPipe(HashtagSchema));

/** Controlador de rutas `v1/social`, que solo existen con el pilar Social encendido. */
export const SocialRoutes = () => applyDecorators(Controller('v1/social'), PillarRoute('social'));
