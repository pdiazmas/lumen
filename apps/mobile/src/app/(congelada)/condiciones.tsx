import { Button, ListItem, StatusText, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { refreshAccount } from '@/api/refreshAccount';
import { signOutHere } from '@/api/signOutHere';
import { useAction } from '@/api/useAction';
import { isCompiled } from '@/pillars/registry';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Los Términos han cambiado en algo importante (NUC-23): se leen y se aceptan, o uno se lleva lo suyo. */
export default function Condiciones() {
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const accept = useAction(async () => {
    await accountApi.acceptTerms();
    await refreshAccount();
  });

  return (
    <Screen
      header={<ScreenHeader title={t('terms.title')} />}
      footer={
        <>
          <Button
            label={t('terms.accept')}
            block
            loading={accept.busy}
            onPress={() => void accept.run()}
          />
          <Button
            label={t('settings.signOut')}
            variant="ghost"
            block
            onPress={() => setLeaving(true)}
          />
        </>
      }
    >
      <Text tone="inkMuted">{t('terms.text')}</Text>
      <StatusText variant="bodySm" message={accept.error} />
      <ListSection title={t('terms.read')}>
        <ListItem
          icon="recibo"
          title={t('auth.readTerms')}
          chevron
          last
          onPress={() => router.push('/legal')}
        />
      </ListSection>
      <ListSection title={t('terms.decline')}>
        {isCompiled('banco') ? (
          <ListItem
            icon="banco"
            title={t('banco.cashOut.title')}
            chevron
            onPress={() => router.push('/banco/sacar')}
          />
        ) : null}
        <ListItem
          icon="descargar"
          title={t('privacy.download')}
          chevron
          onPress={() => router.push('/privacidad/descargar')}
        />
        <ListItem
          icon="papelera"
          title={t('privacy.delete')}
          chevron
          last
          onPress={() => router.push('/privacidad/borrar')}
        />
      </ListSection>
      {leaving ? (
        <ConfirmSheet
          title={t('settings.signOut')}
          text={t('terms.signOut')}
          onConfirm={signOutHere}
          onClose={() => setLeaving(false)}
        />
      ) : null}
    </Screen>
  );
}
