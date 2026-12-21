import { NOTIFICATION_TOPICS, type NotificationPrefs } from '@lumen/contracts';
import { Switch } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { safetyApi } from '@/api/safety';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Notificaciones (m-nuc-notif-ajustes, NUC-16): por pilar y generales. Cada cambio se guarda al momento. */
export default function Notificaciones() {
  const { t } = useTranslation();
  const load = useCallback(() => safetyApi.notificationPrefs(), []);
  const { data, reload } = useResource<NotificationPrefs>(load);
  const save = async (next: NotificationPrefs) => {
    await safetyApi.setNotificationPrefs(next);
    await reload();
  };

  return (
    <Screen header={<ScreenHeader title={t('safety.notifications')} leading={<BackButton />} />}>
      {data ? (
        <>
          <ListSection title={t('safety.byPillar')}>
            {NOTIFICATION_TOPICS.map((topic, i) => (
              <Switch
                key={topic}
                label={t(`safety.topic.${topic}`)}
                description={t(`safety.topicSub.${topic}`)}
                value={data.topics[topic]}
                onChange={(on) => void save({ ...data, topics: { ...data.topics, [topic]: on } })}
                last={i === NOTIFICATION_TOPICS.length - 1}
              />
            ))}
          </ListSection>
          <ListSection title={t('safety.general')}>
            <Switch
              label={t('safety.quietHours')}
              description={t('safety.quietHoursSub')}
              value={data.quietHours}
              onChange={(quietHours) => void save({ ...data, quietHours })}
            />
            <Switch
              label={t('safety.lockScreen')}
              value={data.lockScreenContent}
              onChange={(lockScreenContent) => void save({ ...data, lockScreenContent })}
              last
            />
          </ListSection>
        </>
      ) : null}
    </Screen>
  );
}
