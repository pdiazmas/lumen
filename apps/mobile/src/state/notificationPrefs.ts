import { NotificationPrefsSchema, type NotificationPrefs } from '@lumen/contracts';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { safetyApi } from '@/api/safety';
import { useRetryWhile } from '@/api/useRetryWhile';
import { AWAY_MS, onReturn } from '@/shell/onReturn';
import { onSignOut } from './session';
import { notificationPrefsStorage } from './tokenStorage';

/** Preferencias de avisos de la cuenta, para quien avisa dentro de la app y para la pantalla que las cambia. */
export const useNotificationPrefs = create<{
  prefs: NotificationPrefs | null;
  /** Vienen del servidor en esta apertura; si no, son las guardadas en el móvil y se piden. */
  fresh: boolean;
}>(() => ({ prefs: null, fresh: false }));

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
  useNotificationPrefs.setState({ prefs: null, fresh: false });
  void notificationPrefsStorage.clear().catch(() => undefined);
});

function confirm(prefs: NotificationPrefs) {
  confirmed = prefs;
  void notificationPrefsStorage.save(prefs).catch(() => undefined);
}

/** Pide las preferencias. Si mientras tanto se toca un interruptor, la respuesta ya es vieja y se tira. */
export async function loadNotificationPrefs(): Promise<void> {
  const asked = version;
  const prefs = await safetyApi.notificationPrefs();
  if (asked !== version) return;
  confirm(prefs);
  useNotificationPrefs.setState({ prefs, fresh: true });
}

/** Las últimas que se guardaron en el móvil, mientras el servidor no contesta. */
async function restoreNotificationPrefs(): Promise<void> {
  const asked = version;
  const saved = NotificationPrefsSchema.safeParse(await notificationPrefsStorage.load());
  if (!saved.success || asked !== version || useNotificationPrefs.getState().prefs) return;
  useNotificationPrefs.setState({ prefs: saved.data });
}

/**
 * Las trae al abrir la app, insistiendo mientras no se pueda, y otra vez al volver tras un rato: se
 * han podido cambiar en otro móvil.
 */
export function useLoadNotificationPrefs() {
  const missing = useNotificationPrefs((s) => !s.fresh);
  const waiting = useRef(false);
  const load = () => {
    if (waiting.current || AppState.currentState !== 'active') return;
    waiting.current = true;
    void loadNotificationPrefs()
      .catch(() => undefined)
      .finally(() => {
        waiting.current = false;
      });
  };
  useRetryWhile(missing, load);
  useEffect(() => {
    void restoreNotificationPrefs().catch(() => undefined);
    if (!useNotificationPrefs.getState().fresh) load();
    return onReturn((away) => away >= AWAY_MS && load());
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
      if (mine === owner) confirm(latest);
    });
  saving = save;
  try {
    await save;
  } catch (error) {
    if (turn !== version) throw error;
    const wanted = useNotificationPrefs.getState().prefs;
    useNotificationPrefs.setState({ prefs: confirmed });
    // Sin respuesta, el cambio puede haberse guardado: lo dice el servidor.
    await loadNotificationPrefs().catch(() => undefined);
    const { prefs: now } = useNotificationPrefs.getState();
    if (JSON.stringify(now) !== JSON.stringify(wanted)) throw error;
  }
}

/** Franja de «No molestar» (NUC-16), en la hora del móvil. */
const QUIET_FROM = 23;
const QUIET_TO = 8;

export const inQuietHours = (now = new Date()) =>
  now.getHours() >= QUIET_FROM || now.getHours() < QUIET_TO;
