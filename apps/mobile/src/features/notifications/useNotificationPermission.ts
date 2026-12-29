import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { startAwayNotices } from '@/shell/awayNotices';
import { askPermission } from '@/shell/permission';
import { noticeCollector } from '../../../modules/lumen-notices';

/** El permiso de notificaciones del teléfono, también si se cambia en sus ajustes y se vuelve. */
export function useNotificationPermission() {
  const [permission, setPermission] = useState<Notifications.NotificationPermissionsStatus | null>(
    null,
  );
  /** Este iPhone recoge sus avisos (D-293), y cuándo lo hizo por última vez. */
  const [collected, setCollected] = useState<{ checkedAt: number | null } | null>(null);
  const read = useCallback(async () => {
    const current = await Notifications.getPermissionsAsync().catch(() => null);
    if (!current) return;
    const collector = noticeCollector();
    const look = () =>
      setCollected(collector?.owner() ? { checkedAt: collector.checkedAt() } : null);
    setPermission(current);
    look();
    if (!current.granted) return;
    // Con el permiso recién dado, los avisos empiezan ya y no en la próxima apertura.
    await startAwayNotices().catch(() => undefined);
    look();
  }, []);
  useEffect(() => {
    void read();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void read());
    return () => sub.remove();
  }, [read]);
  // Sin permiso no suena ninguno: encenderlos lo pide o, si ya se negó, abre los ajustes del móvil.
  const allow = async () => {
    await askPermission(Notifications.requestPermissionsAsync, permission).catch(() => false);
    await read();
  };
  return { permission, collected, allow };
}
