import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { onBrowserNotice } from './browserNotices';

/** Lo que lleva un aviso programado en este móvil para abrir su pantalla al tocarlo. */
export const noticeLink = (href: string) => ({ href });

/** Abre la pantalla del aviso que se ha tocado, también si la app estaba cerrada. */
export function useNotificationLinks() {
  useEffect(() => {
    if (Platform.OS === 'web') return onBrowserNotice(({ href }) => router.push(href as never));
    const open = ({ notification }: Notifications.NotificationResponse) => {
      const href = notification.request.content.data?.href;
      if (typeof href === 'string' && href.startsWith('/')) router.push(href as never);
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      Notifications.clearLastNotificationResponse();
      open(last);
    }
    const listener = Notifications.addNotificationResponseReceivedListener(open);
    return () => listener.remove();
  }, []);
}
