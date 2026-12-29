import {
  NOTIFICATION_TOPICS,
  type NotificationPrefs,
  type NotificationTopic,
} from '@lumen/contracts';
import { StatusText, Switch } from '@lumen/ui';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, Platform } from 'react-native';
import { useResource } from '@/api/useResource';
import { BrowserNotices } from '@/features/notifications/BrowserNotices';
import { isCompiled } from '@/pillars/registry';
import { noticeCollector } from '../../../../modules/lumen-notices';
import { startAwayNotices } from '@/shell/awayNotices';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { askPermission } from '@/shell/permission';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useTimeAgo } from '@/shell/useFormatDate';
import {
  changeNotificationPrefs,
  loadNotificationPrefs,
  useNotificationPrefs,
} from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';

const isShown = (topic: NotificationTopic) => topic === 'messages' || isCompiled(topic);

/** El permiso de notificaciones del teléfono, también si se cambia en sus ajustes y se vuelve. */
function useNotificationPermission() {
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
  return { permission, collected, read };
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
  const ago = useTimeAgo();
  const { permission, collected, read } = useNotificationPermission();
  // Sin permiso no suena ninguno: encenderlos lo pide o, si ya se negó, abre los ajustes del móvil.
  const allow = async () => {
    await askPermission(Notifications.requestPermissionsAsync, permission).catch(() => false);
    await read();
  };
  const setComeBack = async (on: boolean) => {
    usePreferences.getState().setComeBack(on);
    if (on && !permission?.granted) await allow();
  };
  const awayText = !permission?.granted
    ? t('safety.away.off')
    : !collected
      ? t('safety.away.reminders')
      : [
          t('safety.away.collects'),
          collected.checkedAt &&
            t('safety.away.checked', { when: ago(new Date(collected.checkedAt).toISOString()) }),
        ]
          .filter(Boolean)
          .join(' ');
  const change = (next: (current: NotificationPrefs) => NotificationPrefs) => {
    setSaveFailed(false);
    changeNotificationPrefs(next).catch(() => setSaveFailed(true));
  };

  return (
    <Screen header={<ScreenHeader title={t('safety.notifications')} leading={<BackButton />} />}>
      <StatusText message={saveFailed ? t('common.saveFailed') : null} />
      {Platform.OS === 'web' ? (
        <BrowserNotices />
      ) : (
        <ListSection title={t('safety.away.title')}>
          <Switch
            label={t('safety.away.row')}
            description={awayText}
            value={permission?.granted === true}
            // Quitar el permiso solo se puede en los ajustes del móvil.
            onChange={(on) => void (on ? allow() : Linking.openSettings())}
            last
          />
        </ListSection>
      )}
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
