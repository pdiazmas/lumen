import { announce, Button, EmptyState, useAnnouncement } from '@lumen/ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** No se ha podido cargar la pantalla: lo dice y deja reintentar, en vez de quedarse en blanco. */
export function LoadError({ onRetry }: { onRetry: () => unknown }) {
  const { t } = useTranslation();
  const title = t('errors.loadFailed');
  useAnnouncement(title, true);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const retry = async () => {
    await onRetry();
    // Ha vuelto a fallar: en la pantalla no cambia nada, así que se dice otra vez.
    if (shown.current) announce(title);
  };
  return (
    <EmptyState
      icon="sin-conexion"
      title={title}
      text={t('errors.loadFailedText')}
      action={<Button label={t('common.retry')} variant="secondary" onPress={() => void retry()} />}
    />
  );
}
