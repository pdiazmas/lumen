import { DATING_ANSWERS_MAX, DATING_PHOTOS_MAX, type DatingProfile } from '@lumen/contracts';
import { Button, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { citasApi } from './api';

/** Lo que falta para el 100 %, y en qué paso del formulario se añade. */
function useMissing() {
  const { t } = useTranslation();
  return ({ photos, answers, job, city }: DatingProfile) => {
    const media = [
      photos.length < DATING_PHOTOS_MAX &&
        t('citas.missingPhotos', { count: DATING_PHOTOS_MAX - photos.length }),
      answers.length < DATING_ANSWERS_MAX &&
        t('citas.missingAnswers', { count: DATING_ANSWERS_MAX - answers.length }),
    ].filter(Boolean);
    const about = [!job && t('citas.job'), !city && t('citas.city')].filter(Boolean);
    return { list: [...about, ...media].join(' · '), step: about.length ? '1' : '2' };
  };
}

/** Mientras no hay nadie, algo que hacer: completar el perfil, si le falta algo. */
export function ImproveProfile({ block }: { block?: boolean }) {
  const { t } = useTranslation();
  const missingIn = useMissing();
  const { data } = useFocusedResource(citasApi.status);
  if (!data?.profile || data.profile.completeness >= 100) return null;
  const { list, step } = missingIn(data.profile);
  return (
    <View style={{ gap: space[2] }}>
      <Button
        label={t('citas.improveProfile', { value: data.profile.completeness })}
        variant="secondary"
        block={block}
        centered
        onPress={() => router.push({ pathname: '/citas/perfil', params: { paso: step } })}
      />
      <Text variant="bodySm" tone="inkMuted" align="center">
        {t('citas.improveMissing', { list })}
      </Text>
    </View>
  );
}
