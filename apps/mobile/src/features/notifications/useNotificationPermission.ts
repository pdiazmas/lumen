import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { toldAtOnce, startAwayNotices } from '@/shell/awayNotices';
import { askPermission } from '@/shell/permission';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { noticeCollector } from '../../../modules/lumen-notices';
import { reminderChannel } from '@/shell/reminderChannel';

/** El permiso de notificaciones del teléfono, también si se cambia en sus ajustes y se vuelve. */
export function useNotificationPermission() {
  const [permission, setPermission] = useState<Notifications.NotificationPermissionsStatus | null>(
    null,
  );
  /** Le llegan al momento, por Apple o por Google. */
  const [instant, setInstant] = useState(false);
  /** Este iPhone recoge sus avisos (D-293), y cuándo lo hizo por última vez. */
  const [collected, setCollected] = useState<{ checkedAt: number | null } | null>(null);
  const read = useCallback(async () => {
    const current = await Notifications.getPermissionsAsync().catch(() => null);
    if (!current) return;
    const collector = noticeCollector();
    const look = () => {
      setInstant(toldAtOnce());
      setCollected(collector?.owner() ? { checkedAt: collector.checkedAt() } : null);
    };
    setPermission(current);
    look();
    if (!current.granted) return;
    // Con el permiso recién dado, los avisos empiezan ya y no en la próxima apertura.
    await startAwayNotices().catch(() => undefined);
    look();
  }, []);
  // Los de Apple esperan a saber si han de decir quién escribe (D-299).
  const sayWho = useNotificationPrefs((state) => state.prefs?.lockScreenContent);
  useEffect(() => {
    void read();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void read());
    return () => sub.remove();
  }, [read, sayWho]);
  // Sin permiso no suena ninguno: encenderlos lo pide o, si ya se negó, abre los ajustes del móvil.
  const allow = async () => {
    // Android solo pregunta si la app ya tiene un canal donde enseñarlos.
    await reminderChannel('avisos');
    await askPermission(Notifications.requestPermissionsAsync, permission).catch(() => false);
    await read();
  };
  return { permission, instant, collected, allow };
}
