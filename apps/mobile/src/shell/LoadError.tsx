import { Button, EmptyState } from '@lumen/ui';
import { useTranslation } from 'react-i18next';

/** No se ha podido cargar la pantalla: lo dice y deja reintentar, en vez de quedarse en blanco. */
export function LoadError({ onRetry }: { onRetry: () => unknown }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="sin-conexion"
      title={t('errors.loadFailed')}
      text={t('errors.loadFailedText')}
      action={
        <Button label={t('common.retry')} variant="secondary" onPress={() => void onRetry()} />
      }
    />
  );
}
