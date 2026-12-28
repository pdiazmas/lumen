import { Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';

/** Qué falta para poder pulsar el botón de debajo: apagado y sin motivo, no se sabe cómo seguir. */
export function Lacking({ fields }: { fields: string[] }) {
  const { t } = useTranslation();
  if (!fields.length) return null;
  return (
    <Text variant="bodySm" tone="inkMuted">
      {t('trabajo.lacking', { fields: fields.join(', ') })}
    </Text>
  );
}
