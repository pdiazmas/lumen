import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Lo que pide la identidad verificada (NUC-06): se dice antes y se lleva a verificarla. `back`, adónde volver. */
export function VerifyFirst({ text, back }: { text: string; back: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="verificado"
      title={t('kyc.title')}
      text={text}
      action={
        <Button
          label={t('kyc.verify')}
          onPress={() => router.push({ pathname: '/verificacion', params: { volver: back } })}
        />
      }
    />
  );
}
