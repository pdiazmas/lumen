import { Button, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { citasApi } from './api';
import { isWidest } from './widest';

const loadPending = async () => {
  const [{ likesReceived }, { preferences }] = await Promise.all([
    citasApi.matches(),
    citasApi.status(),
  ]);
  return { count: likesReceived, far: isWidest(preferences) };
};

/** Sin más perfiles, quien te ha dado like y no sale es porque no encaja con tus preferencias o está lejos. */
export function PendingLikes() {
  const { t } = useTranslation();
  const { data } = useFocusedResource(loadPending);
  if (!data?.count) return null;
  return (
    <SecurityAlert
      tone="info"
      title={t('citas.pendingTitle', { count: data.count })}
      text={t(data.far ? 'citas.pendingFar' : 'citas.pendingText', { count: data.count })}
      actions={
        <Button
          label={t('citas.open')}
          variant="secondary"
          small
          onPress={() => router.push('/citas/likes')}
        />
      }
    />
  );
}
