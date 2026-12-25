import { Button, EmptyState, ListItem, SecurityAlert, Text } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { KYC_STEPS } from '@/features/kyc/CaptureScreen';
import { StepDots } from '@/shell/StepDots';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { pillarList, VERIFIED_PILLARS } from '@/pillars/names';
import { useSession } from '@/state/session';

/** Verifica tu identidad (m-nuc-kyc-intro, NUC-05): qué se pide y qué se hace con los datos. */
export default function VerificacionIntro() {
  const { t } = useTranslation();
  const { volver } = useLocalSearchParams<{ volver?: string }>();
  const verified = useSession((s) => Boolean(s.account?.verified));
  const state = useSession((s) => s.account?.verification);
  const { run, busy, error } = useAction(async () => {
    const { sessionId } = await accountApi.startVerification();
    router.push({ pathname: '/verificacion/captura', params: { sessionId, volver } });
  });

  // En revisión o con un resultado definitivo no hay nada que repetir: se enseña cómo está.
  if (state === 'pending' || state === 'underage')
    return <Redirect href={{ pathname: '/verificacion/estado', params: { volver } }} />;
  // Con la identidad ya verificada no hay nada que empezar (un enlace antiguo puede traer aquí).
  if (verified) {
    return (
      <Screen header={<ScreenHeader title={t('kyc.title')} leading={<BackButton />} />}>
        <EmptyState icon="verificado" title={t('kyc.approved')} />
      </Screen>
    );
  }
  return (
    <Screen
      header={<ScreenHeader title={t('kyc.title')} leading={<BackButton />} />}
      footer={<Button label={t('kyc.start')} block loading={busy} onPress={() => void run()} />}
    >
      <StepDots current={1} total={KYC_STEPS} />
      <Text tone="inkMuted">{t('kyc.intro', { pillars: pillarList(t, VERIFIED_PILLARS) })}</Text>
      <View>
        <ListItem icon="tarjeta" title={t('kyc.doc')} subtitle={t('kyc.docSub')} />
        <ListItem icon="perfil" title={t('kyc.selfie')} subtitle={t('kyc.selfieSub')} />
        <ListItem icon="verificado" title={t('kyc.badge')} subtitle={t('kyc.badgeSub')} last />
      </View>
      <SecurityAlert
        tone="info"
        icon="candado"
        title={t('kyc.dataTitle')}
        text={t('kyc.dataText')}
      />
      {error ? (
        <Text variant="bodySm" tone="danger">
          {error}
        </Text>
      ) : null}
    </Screen>
  );
}
