import { Button, useAnnouncement } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useCopy } from './useCopy';

/** Copia un texto y lo dice, también al lector de pantalla. */
export function CopyButton({ label, text }: { label: string; text: string }) {
  const { t } = useTranslation();
  const { copy, copied } = useCopy();
  useAnnouncement(copied ? t('common.copied') : null, true);
  return (
    <Button
      label={copied ? t('common.copied') : label}
      icon="copiar"
      variant="secondary"
      block
      onPress={() => void copy(text)}
    />
  );
}
