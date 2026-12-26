import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';
import { ConfirmSheet } from '@/shell/ConfirmSheet';

/** El sitio al que lleva de verdad: «https://banco.es@otro.com» es otro.com. */
function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** Antes de abrir una dirección de un chat se dice a qué sitio lleva y que está fuera de LUMEN. */
export function LinkSheet({ url, onClose }: { url: string; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ConfirmSheet
      title={t('messages.openLink')}
      text={t('messages.openLinkText', { site: hostOf(url) })}
      onClose={onClose}
      onConfirm={async () => {
        await Linking.openURL(url);
        onClose();
      }}
    />
  );
}
