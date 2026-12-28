import { Button, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Sin perfil profesional no hay candidatura ni empresa: se dice para qué y se lleva a crearlo. */
export function NeedProfile({
  text,
  jobId,
  onGo,
}: {
  text: string;
  /** La oferta a la que se quería inscribir: al guardar el perfil se vuelve a ella. */
  jobId?: string;
  onGo: () => void;
}) {
  const { t } = useTranslation();
  return (
    <SecurityAlert
      title={t('trabajo.needProfile')}
      text={text}
      actions={
        <Button
          label={t('trabajo.createProfile')}
          small
          onPress={() => {
            onGo();
            router.push({ pathname: '/trabajo/perfil', params: jobId ? { oferta: jobId } : {} });
          }}
        />
      }
    />
  );
}
