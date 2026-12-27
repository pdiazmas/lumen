import type { DatingStatus } from '@lumen/contracts';
import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { DateNotice } from './DateNotice';
import { PaidPlan } from './PaidPlan';
import { RemoveProfile } from './RemoveProfile';

/** Alta en Citas (m-cit-alta): sin identidad verificada se pide verificarla primero (CIT-03). */
export function Welcome({
  status: { verified, profile, ownPlan },
  onRemoved,
}: {
  status: DatingStatus;
  onRemoved: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Screen
      header={<ScreenHeader title={t('citas.welcomeTitle')} />}
      footer={
        verified ? (
          <Button
            label={t('citas.createProfile')}
            block
            onPress={() => router.push('/citas/perfil')}
          />
        ) : (
          <Button
            label={t('citas.verifyFirst')}
            block
            onPress={() => router.push({ pathname: '/verificacion', params: { volver: '/citas' } })}
          />
        )
      }
    >
      <DateNotice />
      <EmptyState
        icon="verificado"
        title={t('citas.welcomeHeadline')}
        text={t(
          verified
            ? 'citas.welcomeVerifiedText'
            : profile
              ? 'citas.welcomeAgainText'
              : 'citas.welcomeText',
        )}
      />
      <PaidPlan plan={ownPlan} />
      {/* Quien ha perdido la verificación puede no recuperarla: sus fotos se borran igual. */}
      {profile ? <RemoveProfile onRemoved={onRemoved} /> : null}
    </Screen>
  );
}
