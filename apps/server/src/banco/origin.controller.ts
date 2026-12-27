import type { Comida } from '@lumen/comida';
import type { MovementOrigin } from '@lumen/contracts';
import type { Tienda } from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import { Get, Inject, Optional } from '@nestjs/common';
import { COMIDA } from '../comida/tokens';
import { IdParam } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowUnverified } from '../security/decorators';
import { TIENDA } from '../tienda/tokens';
import { BancoEndpoints, BancoRoutes } from './routes';
import { WALLET } from './tokens';

/**
 * De qué pedido es un movimiento (R8A-07). El libro no lo sabe: cada pilar guarda con qué movimiento
 * se le pagó, se devolvió o se ingresó.
 */
@BancoRoutes('movements')
export class MovementOriginController extends BancoEndpoints {
  constructor(
    @Inject(WALLET) wallet: Wallet,
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
    @Optional() @Inject(TIENDA) private readonly tienda?: Tienda,
  ) {
    super(wallet);
  }

  @AllowUnverified()
  @Get(':id/origin')
  async origin(
    @CurrentPrincipal() { accountId }: Principal,
    @IdParam('id') id: string,
  ): Promise<MovementOrigin> {
    const chargeId = await this.wallet.details.chargeOf(accountId, id);
    const [food, shop] = await Promise.all([
      this.comida?.orders.ofMovement(accountId, id),
      this.tienda?.orders.ofMovement(accountId, id),
    ]);
    return { chargeId, place: food ?? shop ?? null };
  }
}
