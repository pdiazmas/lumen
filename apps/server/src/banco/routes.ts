import type { Wallet } from '@lumen/wallet';
import { applyDecorators, Controller, Inject } from '@nestjs/common';
import { PillarRoute } from '../security/decorators';
import { WALLET } from './tokens';

/** Controlador de rutas `v1/banco`, que solo existen con el pilar Banco encendido. */
export const BancoRoutes = () => applyDecorators(Controller('v1/banco'), PillarRoute('banco'));

/** Base de los controladores de Banco: reciben la Cartera ya creada. */
export abstract class BancoEndpoints {
  constructor(@Inject(WALLET) protected readonly wallet: Wallet) {}
}
