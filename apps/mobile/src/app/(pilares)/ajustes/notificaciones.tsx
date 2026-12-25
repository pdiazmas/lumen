import { NOTIFICATION_TOPICS, type NotificationPrefs } from '@lumen/contracts';
import { StatusText, Switch } from '@lumen/ui';
import * as Notifications from 'expo-notifications';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { compiledPillars } from '@/pillars/registry';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Screen, ScreenHeader } from '@/shell/Screen';
import {
  changeNotificationPrefs,
  loadNotificationPrefs,
  useNotificationPrefs,
} from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';

/**
 * Notificaciones (m-nuc-notif-ajustes, NUC-16): por pilar y generales. Cada cambio se guarda al
 * momento. Lo que se enseña con el móvil bloqueado no se pregunta todavía: los avisos programados
 * son siempre genéricos y no hay otros.
 */
export default function Notificaciones() {
  const { t } = useTranslation();
  // Solo los pilares de este binario y Mensajes, que no es un pilar (TRV-18).
  const pillars: readonly string[] = compiledPillars();
  const topics = NOTIFICATION_TOPICS.filter(
    (topic) => topic === 'messages' || pillars.includes(topic),
  );
  const { failed, reload } = useResource(loadNotificationPrefs);
  const prefs = useNotificationPrefs((state) => state.prefs);
  const [saveFailed, setSaveFailed] = useState(false);
  const comeBack = usePreferences((state) => state.comeBack);
  const sounds = usePreferences((state) => state.sounds);
  const setSounds = usePreferences((state) => state.setSounds);
  // Encender los recordatorios pide el permiso de notificaciones si aún no se ha dado.
  const setComeBack = async (on: boolean) => {
    if (on) await Notifications.requestPermissionsAsync().catch(() => undefined);
    usePreferences.getState().setComeBack(on);
  };
  const change = (next: (current: NotificationPrefs) => NotificationPrefs) => {
    setSaveFailed(false);
    changeNotificationPrefs(next).catch(() => setSaveFailed(true));
  };

  return (
    <Screen header={<ScreenHeader title={t('safety.notifications')} leading={<BackButton />} />}>
      <StatusText message={saveFailed ? t('common.saveFailed') : null} />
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
      ) : null}
      {/* Estos dos son del móvil: se pueden cambiar aunque el servidor no conteste. */}
      <ListSection title={t('safety.inApp')}>
        <Switch
          label={t('safety.comeBack')}
          description={t('safety.comeBackSub')}
          value={comeBack}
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
