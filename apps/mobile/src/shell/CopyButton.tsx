import { Button, useAnnouncement } from '@lumen/ui';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Copia un texto y lo dice, también al lector de pantalla. */
export function CopyButton({ label, text }: { label: string; text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useAnnouncement(copied ? t('common.copied') : null, true);
  return (
    <Button
      label={copied ? t('common.copied') : label}
      icon="copiar"
      variant="secondary"
      block
      onPress={() => void Clipboard.setStringAsync(text).then(() => setCopied(true))}
    />
  );
}
