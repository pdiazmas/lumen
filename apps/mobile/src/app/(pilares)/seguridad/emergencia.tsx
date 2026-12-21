import { Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

/** Bloqueo de emergencia (m-nuc-emergencia, NUC-25): un botón congela toda la cuenta. */
export default function Emergencia() {
  const { t } = useTranslation();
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
            loading={busy}
            onPress={() => void run()}
          />
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('safety.freezeNote')}
          </Text>
        </>
      }
    >
      <EmptyState icon="candado" title={t('safety.freezeTitle')} text={t('safety.freezeText')} />
      <ListSection title={t('safety.whatHappens')}>
        <ListItem
          icon="tarjeta"
          title={t('safety.cardsFrozen')}
          subtitle={t('safety.cardsFrozenSub')}
        />
        <ListItem icon="banco" title={t('safety.paymentsStopped')} />
        <ListItem
          icon="perfil"
          title={t('safety.sessionsClosed')}
          subtitle={t('safety.sessionsClosedSub')}
          last
        />
      </ListSection>
      {error ? (
        <Text variant="bodySm" tone="danger">
          {error}
        </Text>
      ) : null}
    </Screen>
  );
}
