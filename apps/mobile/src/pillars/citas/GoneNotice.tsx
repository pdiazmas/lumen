import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/**
 * Alguien que ya no se puede ver, con la salida para denunciar. `paused`: el match sigue, pero ahora
 * no está disponible (cuenta congelada o con una medida).
 */
export function GoneNotice({ title, paused }: { title: string; paused?: boolean }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="citas"
      title={title}
      text={t(paused ? 'citas.matchPausedText' : 'citas.goneText')}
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
