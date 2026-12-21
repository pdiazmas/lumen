import type { Citas } from '@lumen/citas';
import { applyDecorators, Controller, Inject } from '@nestjs/common';
import { PillarRoute } from '../security/decorators';
import { CITAS } from './tokens';

/** Controlador de rutas `v1/citas`, que solo existen con el pilar Citas encendido. */
export const CitasRoutes = () => applyDecorators(Controller('v1/citas'), PillarRoute('citas'));

/** Base de los controladores de Citas: reciben el pilar ya creado. */
export abstract class CitasEndpoints {
  constructor(@Inject(CITAS) protected readonly citas: Citas) {}
}
