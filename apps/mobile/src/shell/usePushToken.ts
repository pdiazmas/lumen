import { LocaleSchema } from '@lumen/contracts';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Platform } from 'react-native';
import { safetyApi } from '@/api/safety';

/**
 * Dice al servidor a qué iPhone avisar con la app cerrada (NUC-16). No pide permiso: solo si las
 * notificaciones ya están permitidas. Sin la cuenta de desarrollador de Apple el iPhone no da su
 * dirección, y entonces no pasa nada.
 */
export function usePushToken() {
  const { i18n } = useTranslation();
  const language = LocaleSchema.catch('es').parse(i18n.language);
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    let told: string | null = null;
    const tell = async () => {
      if (!(await Notifications.getPermissionsAsync()).granted) return;
      const { data } = await Notifications.getDevicePushTokenAsync();
      const token = String(data).toLowerCase();
      if (token === told) return;
      await safetyApi.setPushToken({ token, language });
      told = token;
    };
    const attempt = () => void tell().catch(() => undefined);
    attempt();
    // El permiso puede darse en los ajustes del móvil y volver.
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') attempt();
    });
    return () => listener.remove();
  }, [language]);
}
