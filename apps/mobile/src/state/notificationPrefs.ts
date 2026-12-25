import type { NotificationPrefs } from '@lumen/contracts';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { safetyApi } from '@/api/safety';
import { onSignOut } from './session';

/** Preferencias de avisos de la cuenta, para quien avisa dentro de la app y para la pantalla que las cambia. */
export const useNotificationPrefs = create<{ prefs: NotificationPrefs | null }>(() => ({
  prefs: null,
}));
onSignOut(() => useNotificationPrefs.setState({ prefs: null }));

export async function loadNotificationPrefs(): Promise<NotificationPrefs> {
  const prefs = await safetyApi.notificationPrefs();
  useNotificationPrefs.setState({ prefs });
  return prefs;
}

/** Las trae al abrir la app y, si no se pudo (sin conexión), al volver a ella. */
export function useLoadNotificationPrefs() {
  useEffect(() => {
    const load = () => {
      if (AppState.currentState !== 'active' || useNotificationPrefs.getState().prefs) return;
      void loadNotificationPrefs().catch(() => undefined);
    };
    load();
    const sub = AppState.addEventListener('change', load);
    return () => sub.remove();
  }, []);
}

let saving: Promise<unknown> = Promise.resolve();

/**
 * Cambia una preferencia: se ve al momento y se guarda detrás de los cambios anteriores. El
 * servidor recibe siempre el objeto entero tal como está en ese momento, así que dos interruptores
 * tocados seguidos no se pisan. Si falla, vuelve lo que tenga el servidor y se avisa a quien llama.
 */
export async function changeNotificationPrefs(
  change: (prefs: NotificationPrefs) => NotificationPrefs,
): Promise<void> {
  const { prefs } = useNotificationPrefs.getState();
  if (!prefs) return;
  useNotificationPrefs.setState({ prefs: change(prefs) });
  const save = saving
    .catch(() => undefined)
    .then(async () => {
      const latest = useNotificationPrefs.getState().prefs;
      if (latest) await safetyApi.setNotificationPrefs(latest);
    });
  saving = save;
  try {
    await save;
  } catch (error) {
    // Sin conexión tampoco se puede releer: al menos se deshace este cambio.
    await loadNotificationPrefs().catch(() => useNotificationPrefs.setState({ prefs }));
    throw error;
  }
}

/** Franja de «No molestar» (NUC-16), en la hora del móvil. */
const QUIET_FROM = 23;
const QUIET_TO = 8;

export const inQuietHours = (now = new Date()) =>
  now.getHours() >= QUIET_FROM || now.getHours() < QUIET_TO;
