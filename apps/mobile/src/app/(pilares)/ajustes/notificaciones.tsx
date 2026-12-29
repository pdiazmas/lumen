import {
  NOTIFICATION_TOPICS,
  type NotificationPrefs,
  type NotificationTopic,
} from '@lumen/contracts';
import { StatusText, Switch } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform } from 'react-native';
import { useResource } from '@/api/useResource';
import { BrowserNotices } from '@/features/notifications/BrowserNotices';
import { useNotificationPermission } from '@/features/notifications/useNotificationPermission';
import { isCompiled } from '@/pillars/registry';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useTimeAgo } from '@/shell/useFormatDate';
import {
  changeNotificationPrefs,
  loadNotificationPrefs,
  useNotificationPrefs,
} from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';
import { noticeCollector } from '../../../../modules/lumen-notices';

const isShown = (topic: NotificationTopic) => topic === 'messages' || isCompiled(topic);

/**
 * Notificaciones (m-nuc-notif-ajustes, NUC-16): por pilar y generales. Cada cambio se guarda al
 * momento. Quién escribe y qué solo se pregunta donde el móvil puede descifrarlo (D-298); los demás
 * avisos son siempre genéricos.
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
  const canPreview = noticeCollector()?.canPreview() === true;
  const { permission, instant, collected, allow } = useNotificationPermission();
  const setComeBack = async (on: boolean) => {
    usePreferences.getState().setComeBack(on);
    if (on && !permission?.granted) await allow();
  };
  const awayText = !permission?.granted
    ? t('safety.away.off')
    : !collected
      ? t(instant ? 'safety.away.instant' : 'safety.away.reminders')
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
              last={!canPreview}
            />
            {canPreview ? (
              <Switch
                label={t('safety.sayWho')}
                description={t('safety.sayWhoSub')}
                value={prefs.lockScreenContent}
                onChange={(lockScreenContent) =>
                  change((current) => ({ ...current, lockScreenContent }))
                }
                last
              />
            ) : null}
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
