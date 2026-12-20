import type { SessionTokens } from '@lumen/contracts';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'lumen.session';

/**
 * Tokens de sesión: en el llavero del sistema en iOS y Android (nunca en AsyncStorage, SEC-16).
 * En el navegador solo viven en memoria: al cerrar la pestaña hay que volver a entrar.
 */
let memory: SessionTokens | null = null;
const native = Platform.OS === 'ios' || Platform.OS === 'android';

export const tokenStorage = {
  async load(): Promise<SessionTokens | null> {
    if (!native) return memory;
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? (JSON.parse(raw) as SessionTokens) : null;
  },
  async save(tokens: SessionTokens): Promise<void> {
    if (!native) {
      memory = tokens;
      return;
    }
    await SecureStore.setItemAsync(KEY, JSON.stringify(tokens), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  async clear(): Promise<void> {
    memory = null;
    if (native) await SecureStore.deleteItemAsync(KEY);
  },
};
