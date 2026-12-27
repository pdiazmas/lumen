import { Button, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Sin perfil profesional no hay candidatura ni empresa: se dice para qué y se lleva a crearlo. */
export function NeedProfile({ text, onGo }: { text: string; onGo: () => void }) {
  const { t } = useTranslation();
  return (
    <SecurityAlert
      title={t('trabajo.needProfile')}
      text={text}
      actions={
        <Button
          label={t('trabajo.createProfile')}
          small
          onPress={() => {
            onGo();
            router.push('/trabajo/perfil');
          }}
        />
      }
    />
  );
}
