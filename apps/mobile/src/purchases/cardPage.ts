import type { ProviderPage, ProviderReturn } from '@lumen/contracts';
import { openAuthSessionAsync } from 'expo-web-browser';
import { Platform } from 'react-native';
import { isCompiled } from '@/pillars/registry';

/** Sin Banco se paga con tarjeta, en la página del proveedor de pagos (D-297). */
export const byCard = () => !isCompiled('banco');

/** Marca la vuelta en la dirección: en el navegador la pantalla se abre de nuevo. */
export const RETURNED = { vuelta: '1' } as const;

/**
 * Va a la página del proveedor y vuelve a `path`. En la app se abre encima y se espera a que se
 * cierre. En el navegador se sale de LUMEN: la promesa no acaba, porque la página ya es otra.
 */
export async function visitProvider(
  path: string,
  open: (back: ProviderReturn) => Promise<ProviderPage>,
): Promise<void> {
  if (Platform.OS !== 'web') {
    const { url } = await open({ path, app: true });
    if (url) await openAuthSessionAsync(url, 'lumen://');
    return;
  }
  const query = new URLSearchParams({
    ...Object.fromEntries(new URLSearchParams(location.search)),
    ...RETURNED,
  });
  const { url } = await open({ path: `${path}?${query}`, app: false });
  if (!url) return;
  location.assign(url);
  await new Promise(() => undefined);
}
