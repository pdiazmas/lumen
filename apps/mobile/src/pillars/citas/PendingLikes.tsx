import { Button, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { citasApi } from './api';

/** Sin más perfiles, quien te ha dado like y no sale es porque no encaja con tus preferencias. */
export function PendingLikes() {
  const { t } = useTranslation();
  const { data } = useFocusedResource(citasApi.matches);
  if (!data?.likesReceived) return null;
  return (
    <SecurityAlert
      tone="info"
      title={t('citas.pendingTitle', { count: data.likesReceived })}
      text={t('citas.pendingText')}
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
