import { Button } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { citasApi } from './api';

/** Mientras no hay nadie, algo que hacer: completar el perfil, si le falta algo. */
export function ImproveProfile() {
  const { t } = useTranslation();
  const { data } = useFocusedResource(citasApi.status);
  if (!data?.profile || data.profile.completeness >= 100) return null;
  return (
    <Button
      label={t('citas.improveProfile', { value: data.profile.completeness })}
      variant="secondary"
      centered
      onPress={() => router.push('/citas/perfil')}
    />
  );
}
