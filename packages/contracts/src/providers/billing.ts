import { LumenError } from '../errors';
import type { Purchase } from '../plus';
import type { StoreBilling } from './index';

const PREFIX = 'simulado:';

/** Recibo de una compra simulada: el móvil lo genera sin pasar por ninguna tienda. */
export const simulatedReceipt = (productId: string) => `${PREFIX}${productId}`;

/**
 * Tienda simulada (STACK.md, coste cero): acepta solo recibos simulados y no cobra nada. La real
 * comprobará los recibos de App Store y Google Play antes del lanzamiento.
 */
export class FakeStoreBilling implements StoreBilling {
  async verifyPurchase(_platform: 'ios' | 'android' | 'web', receipt: string) {
    const productId = receipt.startsWith(PREFIX) ? receipt.slice(PREFIX.length) : null;
    return { valid: productId !== null, productId };
  }
}

/** Comprueba en el servidor que la compra es válida y de este producto; si no, o si no se vende nada, no se activa. */
export async function confirmPurchase(
  billing: StoreBilling | null,
  purchase: Purchase,
  productId: string,
): Promise<void> {
  if (!billing) throw new LumenError('NOT_FOUND');
  const result = await billing.verifyPurchase(purchase.platform, purchase.receipt);
  if (!result.valid || result.productId !== productId)
    throw new LumenError('VALIDATION_FAILED', undefined, [
      { path: 'purchase', message: 'La compra no es válida para este plan.' },
    ]);
}
