import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const native = Platform.OS === 'ios' || Platform.OS === 'android';

/**
 * Valor secreto en el llavero del sistema en iOS y Android (nunca en AsyncStorage, SEC-16).
 * En el navegador solo vive en memoria: al cerrar la pestaña se pierde.
 */
export function secureValue<T>(key: string) {
  let memory: T | null = null;
  return {
    async load(): Promise<T | null> {
      if (!native) return memory;
      const raw = await SecureStore.getItemAsync(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        // Un valor a medio escribir no se puede leer: cuenta como si no hubiera nada guardado.
        return null;
      }
    },
    async save(value: T): Promise<void> {
      if (!native) {
        memory = value;
        return;
      }
      await SecureStore.setItemAsync(key, JSON.stringify(value), {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    },
    async clear(): Promise<void> {
      memory = null;
      if (native) await SecureStore.deleteItemAsync(key);
    },
  };
}
