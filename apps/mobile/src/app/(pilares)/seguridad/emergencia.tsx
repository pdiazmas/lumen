import { Button, EmptyState, ListItem, SecurityAlert, Sheet, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { compiledPillars } from '@/pillars/registry';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

/** Bloqueo de emergencia (m-nuc-emergencia, NUC-25): un botón congela toda la cuenta. */
export default function Emergencia() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  // Reactivar pide un selfie y una passkey o la contraseña de dos pasos: sin ninguna, no hay vuelta.
  const canReactivate = (account?.passkeys ?? 0) > 0 || !!account?.secondFactor;
  const bank = compiledPillars().includes('banco');
  const [confirming, setConfirming] = useState(false);
  const { run, busy, error } = useAction(async () => {
    await safetyApi.freeze();
    useSession.getState().setAccount(await accountApi.me());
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
            {t(canReactivate ? 'safety.freezeNote' : 'safety.freezeNoteNoFactor')}
          </Text>
        </>
      }
    >
      {/* Arriba, para que se vea y se pueda pulsar antes de congelar. */}
      {canReactivate ? null : (
        <SecurityAlert
          tone="warning"
          title={t('safety.noFactorTitle')}
          text={t('safety.noFactorText')}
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
            <ListItem icon="banco" title={t('safety.paymentsStopped')} />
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
        <Text tone="inkMuted">
          {t(canReactivate ? 'safety.freezeNote' : 'safety.freezeNoteNoFactor')}
        </Text>
        {error ? (
          <Text variant="bodySm" tone="danger" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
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
