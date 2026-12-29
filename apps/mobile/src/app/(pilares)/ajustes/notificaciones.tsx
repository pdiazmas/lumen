import {
  NOTIFICATION_TOPICS,
  type NotificationPrefs,
  type NotificationTopic,
} from '@lumen/contracts';
import { StatusText, Switch } from '@lumen/ui';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Platform } from 'react-native';
import { useResource } from '@/api/useResource';
import { AwayNotices } from '@/features/notifications/AwayNotices';
import { isCompiled } from '@/pillars/registry';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { askPermission } from '@/shell/permission';
import { Screen, ScreenHeader } from '@/shell/Screen';
import {
  changeNotificationPrefs,
  loadNotificationPrefs,
  useNotificationPrefs,
} from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';

/** En el navegador no hay chat (D-278): ahí el interruptor de los mensajes no haría nada. */
const isShown = (topic: NotificationTopic) =>
  topic === 'messages' ? Platform.OS !== 'web' : isCompiled(topic);

/** El permiso de notificaciones del teléfono, también si se cambia en sus ajustes y se vuelve. */
function useNotificationPermission() {
  const [permission, setPermission] = useState<Notifications.NotificationPermissionsStatus | null>(
    null,
  );
  const read = useCallback(
    () => Notifications.getPermissionsAsync().then(setPermission, () => undefined),
    [],
  );
  useEffect(() => {
    void read();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void read());
    return () => sub.remove();
  }, [read]);
  return { permission, read };
}

/**
 * Notificaciones (m-nuc-notif-ajustes, NUC-16): por pilar y generales. Cada cambio se guarda al
 * momento. Lo que se enseña con el móvil bloqueado no se pregunta: los avisos con la app cerrada y
 * los programados son siempre genéricos.
 */
export default function Notificaciones() {
  const { t } = useTranslation();
  const topics = NOTIFICATION_TOPICS.filter(isShown);
  const { failed, reload } = useResource(loadNotificationPrefs);
  // Solo lo que ha dicho el servidor: cambiar una copia vieja del móvil pisaría lo puesto en otro.
  const prefs = useNotificationPrefs((state) => (state.fresh ? state.prefs : null));
  const [saveFailed, setSaveFailed] = useState(false);
  const comeBack = usePreferences((state) => state.comeBack);
  const sounds = usePreferences((state) => state.sounds);
  const setSounds = usePreferences((state) => state.setSounds);
  const { permission, read } = useNotificationPermission();
  // Sin permiso no suena ninguno: encenderlos lo pide o, si ya se negó, abre los ajustes del móvil.
  const setComeBack = async (on: boolean) => {
    usePreferences.getState().setComeBack(on);
    if (!on || permission?.granted) return;
    await askPermission(Notifications.requestPermissionsAsync, permission).catch(() => false);
    await read();
  };
  const change = (next: (current: NotificationPrefs) => NotificationPrefs) => {
    setSaveFailed(false);
    changeNotificationPrefs(next).catch(() => setSaveFailed(true));
  };

  return (
    <Screen header={<ScreenHeader title={t('safety.notifications')} leading={<BackButton />} />}>
      <StatusText message={saveFailed ? t('common.saveFailed') : null} />
      {Platform.OS === 'web' ? null : <AwayNotices />}
      {prefs ? (
        <>
          <ListSection title={t('safety.byPillar')}>
            {topics.map((topic, i) => (
              <Switch
                key={topic}
                label={t(`safety.topic.${topic}`)}
                description={t(`safety.topicSub.${topic}`)}
                value={prefs.topics[topic]}
                onChange={(on) =>
                  change((current) => ({
                    ...current,
                    topics: { ...current.topics, [topic]: on },
                  }))
                }
                last={i === topics.length - 1}
              />
            ))}
          </ListSection>
          <ListSection title={t('safety.general')}>
            <Switch
              label={t('safety.quietHours')}
              description={t('safety.quietHoursSub')}
              value={prefs.quietHours}
              onChange={(quietHours) => change((current) => ({ ...current, quietHours }))}
              last
            />
          </ListSection>
        </>
      ) : failed ? (
        <LoadError onRetry={reload} />
      ) : (
        <Loading />
      )}
      {/* Estos dos son del móvil: se pueden cambiar aunque el servidor no conteste. */}
      <ListSection title={t('safety.inApp')}>
        <Switch
          label={t('safety.comeBack')}
          description={t('safety.comeBackSub')}
          value={comeBack && permission?.granted !== false}
          onChange={(on) => void setComeBack(on)}
        />
        <Switch
          label={t('safety.sounds')}
          description={t('safety.soundsSub')}
          value={sounds}
          onChange={setSounds}
          last
        />
      </ListSection>
    </Screen>
  );
}
