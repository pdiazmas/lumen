import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Las ofertas solo se sirven con la edad verificada (NUC-06): se dice y se lleva a verificarla. */
export function VerifyFirst({ back }: { back: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="verificado"
      title={t('trabajo.verifyFirst')}
      text={t('trabajo.verifyFirstText')}
      action={
        <Button
          label={t('trabajo.verify')}
          onPress={() => router.push({ pathname: '/verificacion', params: { volver: back } })}
        />
      }
    />
  );
}
