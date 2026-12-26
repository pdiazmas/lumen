import { Button, SecurityAlert } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Al llegar desde un aviso de seguridad, lo primero es poder pararlo todo (R8B-06). */
export function NotMeAlert() {
  const { t } = useTranslation();
  const { aviso } = useLocalSearchParams<{ aviso?: string }>();
  if (aviso !== 'seguridad') return null;
  return (
    <SecurityAlert
      tone="danger"
      title={t('banco.notMe.title')}
      text={t('banco.notMe.text')}
      actions={
        <Button
          label={t('banco.notMe.action')}
          small
          onPress={() => router.push('/seguridad/emergencia')}
        />
      }
    />
  );
}
