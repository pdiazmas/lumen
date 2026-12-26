import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Alguien que ya no se puede ver (match deshecho, perfil borrado, bloqueo), con la salida para denunciar. */
export function GoneNotice({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="citas"
      title={title}
      text={t('citas.goneText')}
      action={
        <Button
          label={t('citas.endedTitle')}
          variant="secondary"
          onPress={() => router.push('/citas/terminados')}
        />
      }
    />
  );
}
