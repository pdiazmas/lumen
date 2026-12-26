import type { DatingStatus, Intention } from '@lumen/contracts';
import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { DateNotice } from './DateNotice';
import { IntentionList } from './IntentionList';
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
  const [intention, setIntention] = useState<Intention>('pareja');
  return (
    <Screen
      header={<ScreenHeader title={t('citas.welcomeTitle')} />}
      footer={
        verified ? (
          <Button
            label={t('citas.createProfile')}
            block
            onPress={() =>
              router.push({ pathname: '/citas/perfil', params: { intencion: intention } })
            }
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
      {verified ? <IntentionList value={intention} onChange={setIntention} /> : null}
      <PaidPlan plan={ownPlan} />
      {/* Quien ha perdido la verificación puede no recuperarla: sus fotos se borran igual. */}
      {profile ? <RemoveProfile onRemoved={onRemoved} /> : null}
    </Screen>
  );
}
