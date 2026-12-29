import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { webStorage } from './webStorage';

const native = Platform.OS === 'ios' || Platform.OS === 'android';

/**
 * Valor secreto en el llavero del sistema en iOS y Android (nunca en AsyncStorage, SEC-16).
 * En el navegador, en su almacén: mientras dure la
 * pestaña o hasta salir, según se eligiera al entrar (D-289).
 */
export function secureValue<T>(key: string) {
  return {
    async load(): Promise<T | null> {
      const raw = native ? await SecureStore.getItemAsync(key) : (await webStorage()).getItem(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        // Un valor a medio escribir no se puede leer: cuenta como si no hubiera nada guardado.
        return null;
      }
    },
    async save(value: T): Promise<void> {
      const raw = JSON.stringify(value);
      if (!native) return (await webStorage()).setItem(key, raw);
      await SecureStore.setItemAsync(key, raw, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    },
    async clear(): Promise<void> {
      if (native) await SecureStore.deleteItemAsync(key);
      else (await webStorage()).removeItem(key);
    },
  };
}
