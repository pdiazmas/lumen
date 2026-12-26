import { IconButton } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';

/**
 * Cierra una pantalla de crear (publicación, historia) y vuelve a un sitio fijo: se llega a ellas
 * desde la barra, así que «atrás» llevaría a la última pantalla vista de otro pilar.
 */
export function CloseButton({
  to,
  onClose,
}: {
  to: Href;
  /** Lo que se deja a medias y hay que soltar. */ onClose?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon="cerrar"
      label={t('common.close')}
      onPress={() => {
        onClose?.();
        router.dismissTo(to);
      }}
    />
  );
}
