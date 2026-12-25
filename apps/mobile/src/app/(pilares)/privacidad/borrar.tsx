import { Button, ListItem, SecurityAlert, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { privacyApi } from '@/api/privacy';
import { compiledPillars } from '@/pillars/registry';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useSession } from '@/state/session';

/** Borrar mi cuenta (m-nuc-borrar-cuenta, NUC-17): hay que escribir la palabra de confirmación. */
export default function BorrarCuenta() {
  const { t } = useTranslation();
  const word = t('privacy.confirmWord');
  const [typed, setTyped] = useState('');
  const { run, busy, error, sheet } = useConfirmedAction(async () => {
    await privacyApi.deleteAccount();
    await useSession.getState().signOut();
    router.replace({ pathname: '/', params: { baja: '1' } });
  });

  return (
    <Screen
      header={<ScreenHeader title={t('privacy.delete')} leading={<BackButton />} />}
      footer={
        <>
          <Button
            label={t('privacy.delete')}
            variant="danger"
            block
            disabled={typed.trim().toUpperCase() !== word}
            loading={busy}
            onPress={() => void run()}
          />
          <Button
            label={t('privacy.cancel')}
            variant="secondary"
            block
            onPress={() => router.back()}
          />
        </>
      }
    >
      <SecurityAlert
        tone="danger"
        icon="alerta"
        title={t('privacy.deleteWarn')}
        text={t('privacy.deleteWarnText')}
      />
      {compiledPillars().includes('banco') ? (
        <ListSection title={t('privacy.beforeDelete')}>
          <ListItem
            icon="banco"
            title={t('privacy.legalKeep')}
            subtitle={t('privacy.legalKeepSub')}
            last
          />
        </ListSection>
      ) : null}
      <TextField
        label={t('privacy.confirmLabel', { word })}
        value={typed}
        onChangeText={setTyped}
        placeholder={word}
        autoCapitalize="characters"
        autoCorrect={false}
        error={error ?? undefined}
      />
      {sheet}
    </Screen>
  );
}
