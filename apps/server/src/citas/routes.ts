import type { Citas } from '@lumen/citas';
import { applyDecorators, Controller, Inject, UseGuards } from '@nestjs/common';
import { PillarRoute } from '../security/decorators';
import { RemovedProfileGuard } from './removed.guard';
import { CITAS } from './tokens';

/** Controlador de rutas `v1/citas`, que solo existen con el pilar Citas encendido. */
export const CitasRoutes = () =>
  applyDecorators(Controller('v1/citas'), PillarRoute('citas'), UseGuards(RemovedProfileGuard));

/** Base de los controladores de Citas: reciben el pilar ya creado. */
export abstract class CitasEndpoints {
  constructor(@Inject(CITAS) protected readonly citas: Citas) {}
}
