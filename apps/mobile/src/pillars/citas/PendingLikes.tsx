import {
  DATING_AGE_MAX,
  DATING_AGE_MIN,
  DATING_DISTANCE_MAX_KM,
  GenderSchema,
  type DatingPreferences,
} from '@lumen/contracts';
import { Button, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { citasApi } from './api';

/** No queda nada que ampliar: quien no sale está demasiado lejos. */
const atWidest = (wanted: DatingPreferences) =>
  wanted.interestedIn.length === GenderSchema.options.length &&
  wanted.ageMin === DATING_AGE_MIN &&
  wanted.ageMax === DATING_AGE_MAX &&
  wanted.maxDistanceKm === DATING_DISTANCE_MAX_KM;

const loadPending = async () => {
  const [{ likesReceived }, { preferences }] = await Promise.all([
    citasApi.matches(),
    citasApi.status(),
  ]);
  return { count: likesReceived, far: atWidest(preferences) };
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
