import { applyDecorators, Controller } from '@nestjs/common';
import { PillarRoute } from '../security/decorators';

/** Controlador de rutas `v1/citas`, que solo existen con el pilar Citas encendido. */
export const CitasRoutes = () => applyDecorators(Controller('v1/citas'), PillarRoute('citas'));
