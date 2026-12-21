import { Button, ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { KYC_STEPS } from '@/features/kyc/CaptureScreen';
import { StepDots } from '@/features/kyc/StepDots';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { pillarList, VERIFIED_PILLARS } from '@/pillars/names';

/** Verifica tu identidad (m-nuc-kyc-intro, NUC-05): qué se pide y qué se hace con los datos. */
export default function VerificacionIntro() {
  const { t } = useTranslation();
  const { volver } = useLocalSearchParams<{ volver?: string }>();
  const { run, busy, error } = useAction(async () => {
    const { sessionId } = await accountApi.startVerification();
    router.push({ pathname: '/verificacion/captura', params: { sessionId, volver } });
  });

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
