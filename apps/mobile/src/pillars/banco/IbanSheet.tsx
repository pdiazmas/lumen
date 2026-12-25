import { Button, Sheet, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { Share } from 'react-native';
import { CopyButton } from '@/shell/CopyButton';
import { formatIban } from './money';

/** El IBAN entero, para copiarlo o mandárselo a quien tiene que pagar (BAN-02). */
export function IbanSheet({ iban, onClose }: { iban: string; onClose: () => void }) {
  const { t } = useTranslation();
  const written = formatIban(iban);
  return (
    <Sheet visible title={t('banco.yourIban')} onClose={onClose}>
      <Text tone="inkMuted">{t('banco.yourIbanText')}</Text>
      <Text variant="mono" align="center" selectable>
        {written}
      </Text>
      <CopyButton label={t('banco.copyIban')} text={written} />
      <Button
        label={t('banco.shareIban')}
        icon="compartir"
        block
        onPress={() => void Share.share({ message: written }).catch(() => undefined)}
      />
    </Sheet>
  );
}
