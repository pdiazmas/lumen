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

/** Lo último que el servidor ha confirmado: a lo que se vuelve si un cambio no se guarda. */
let confirmed: NotificationPrefs | null = null;
/** Sube con cada cambio: solo el último decide qué se ve cuando acaba de guardarse. */
let version = 0;
/** Sube al cerrar sesión: lo que siga en marcha es de otra persona y no toca nada. */
let owner = 0;
onSignOut(() => {
  owner += 1;
  version += 1;
  confirmed = null;
  useNotificationPrefs.setState({ prefs: null });
});

/** Pide las preferencias. Si mientras tanto se toca un interruptor, la respuesta ya es vieja y se tira. */
export async function loadNotificationPrefs(): Promise<void> {
  const asked = version;
  const prefs = await safetyApi.notificationPrefs();
  if (asked !== version) return;
  confirmed = prefs;
  useNotificationPrefs.setState({ prefs });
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
 * tocados seguidos no se pisan. Si falla, vuelve lo último confirmado y se avisa a quien llama.
 */
export async function changeNotificationPrefs(
  change: (prefs: NotificationPrefs) => NotificationPrefs,
): Promise<void> {
  const { prefs } = useNotificationPrefs.getState();
  if (!prefs) return;
  const mine = owner;
  const turn = ++version;
  confirmed ??= prefs;
  useNotificationPrefs.setState({ prefs: change(prefs) });
  const save = saving
    .catch(() => undefined)
    .then(async () => {
      const latest = useNotificationPrefs.getState().prefs;
      if (mine !== owner || !latest) return;
      await safetyApi.setNotificationPrefs(latest);
      if (mine === owner) confirmed = latest;
    });
  saving = save;
  try {
    await save;
  } finally {
    if (turn === version) useNotificationPrefs.setState({ prefs: confirmed });
  }
}

/** Franja de «No molestar» (NUC-16), en la hora del móvil. */
const QUIET_FROM = 23;
const QUIET_TO = 8;

export const inQuietHours = (now = new Date()) =>
  now.getHours() >= QUIET_FROM || now.getHours() < QUIET_TO;
