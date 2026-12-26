import type { Comida } from '@lumen/comida';
import type { Tienda } from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import { Logger } from '@nestjs/common';
import { setTimeout as wait } from 'node:timers/promises';

const logger = new Logger('Conciliación');

/** Lecturas seguidas antes de dar un descuadre por bueno: un pago en marcha puede caer entre dos. */
const READS = 3;
/** Entre una y otra: con varios ingresos seguidos, tres lecturas sin espera pueden caer todas en medio. */
const BETWEEN_READS_MS = 500;

/**
 * Comprueba que el dinero cuadra (BAN-02, EST-42): el libro suma cero, nadie está en negativo y en
 * `comercios` hay al menos lo que Comida y la Tienda aún tienen que devolver o ingresar. Falla, para
 * que salte en el panel y en las alertas, diciendo cuánto falta y sin datos de nadie.
 */
export async function reconcile(wallet: Wallet, comida?: Comida, tienda?: Tienda): Promise<void> {
  for (let read = 1; ; read += 1) {
    const [inKitchens, inShops] = await Promise.all([
      comida?.settlements.heldCents() ?? 0,
      tienda?.orders.heldCents() ?? 0,
    ]);
    const { sumCents, overdrawn, merchantCents } = await wallet.ledger.audit();
    const missingCents = Math.max(0, inKitchens + inShops - merchantCents);
    if (!sumCents && !overdrawn && !missingCents) return;
    if (read < READS) {
      await wait(BETWEEN_READS_MS);
      continue;
    }
    logger.error({ sumCents, overdrawn, missingCents }, 'El dinero no cuadra');
    throw new Error('El dinero no cuadra');
  }
}
