import { simulatedReceipt, type Purchase } from '@lumen/contracts';
import { Platform } from 'react-native';

/**
 * Compra en la tienda del móvil. Hoy es simulada: no pasa por App Store ni Google Play y no cobra
 * nada. El servidor confirma el recibo igual que hará con el de la tienda real (D-110).
 */
export async function buy(productId: string): Promise<Purchase> {
  const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';
  return { platform, receipt: simulatedReceipt(productId) };
}
