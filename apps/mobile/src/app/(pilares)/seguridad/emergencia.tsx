import { Button, EmptyState, ListItem, SecurityAlert, Sheet, StatusText, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { refreshAccount } from '@/api/refreshAccount';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { compiledPillars } from '@/pillars/registry';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

/** Bloqueo de emergencia (m-nuc-emergencia, NUC-25): un botón congela toda la cuenta. */
export default function Emergencia() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  // La passkey o la contraseña se han podido poner en otro dispositivo.
  useFocusedResource(refreshAccount);
  // Reactivar pide un selfie y una passkey o la contraseña de dos pasos: sin ninguna, no hay vuelta.
  const passkey = (account?.passkeys ?? 0) > 0;
  const canReactivate = passkey || !!account?.secondFactor;
  const note = (() => {
    if (!canReactivate) return t('safety.freezeNoteNoFactor');
    if (!account?.secondFactor) return t('safety.freezeNote');
    return t(passkey ? 'safety.freezeNoteBoth' : 'safety.freezeNotePassword');
  })();
  const bank = compiledPillars().includes('banco');
  const [confirming, setConfirming] = useState(false);
  const { run, busy, error } = useAction(async () => {
    await safetyApi.freeze().catch((error: unknown) => {
      // Ya lo está: la primera respuesta se perdió.
      if (!(error instanceof ApiError) || error.code !== 'ACCOUNT_FROZEN') throw error;
    });
    await refreshAccount();
    router.replace('/congelada');
  });
  return (
    <Screen
      header={<ScreenHeader title={t('safety.emergencyTitle')} leading={<BackButton />} />}
      footer={
        <>
          <Button
            label={t('safety.freezeNow')}
            variant="danger"
            block
            disabled={!canReactivate}
            onPress={() => setConfirming(true)}
          />
          <Text variant="bodySm" tone="inkMuted" align="center">
            {note}
          </Text>
        </>
      }
    >
      {/* Arriba, para que se vea y se pueda pulsar antes de congelar. */}
      {account?.secondFactor ? null : (
        <SecurityAlert
          tone="warning"
          title={t(passkey ? 'safety.passkeyOnlyTitle' : 'safety.noFactorTitle')}
          text={t(passkey ? 'safety.passkeyOnlyText' : 'safety.noFactorText')}
          actions={
            <Button
              label={t('safety.noFactorAction')}
              variant="solid"
              small
              onPress={() => router.push('/seguridad/dos-pasos')}
            />
          }
        />
      )}
      <EmptyState icon="candado" title={t('safety.freezeTitle')} text={t('safety.freezeText')} />
      <ListSection title={t('safety.whatHappens')}>
        {bank ? (
          <>
            <ListItem
              icon="tarjeta"
              title={t('safety.cardsFrozen')}
              subtitle={t('safety.cardsFrozenSub')}
            />
            <ListItem
              icon="banco"
              title={t('safety.paymentsStopped')}
              subtitle={t('safety.paymentsStoppedSub')}
            />
          </>
        ) : null}
        <ListItem
          icon="perfil"
          title={t('safety.sessionsClosed')}
          subtitle={t('safety.sessionsClosedSub')}
          last
        />
      </ListSection>
      <Sheet
        visible={confirming}
        title={t('safety.freezeConfirm')}
        onClose={() => setConfirming(false)}
      >
        <Text tone="inkMuted">{note}</Text>
        <StatusText variant="bodySm" message={error} />
        <Button
          label={t('safety.freezeNow')}
          variant="danger"
          block
          loading={busy}
          onPress={() => void run()}
        />
        <Button
          label={t('common.cancel')}
          variant="ghost"
          block
          onPress={() => setConfirming(false)}
        />
      </Sheet>
    </Screen>
  );
}
