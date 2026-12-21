import { VerificationStateSchema, type VerificationState } from '@lumen/contracts';
import { Button, EmptyState, type IconName } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { pillarList, VERIFIED_PILLARS } from '@/pillars/names';
import { verificationExit } from '@/features/kyc/exit';

const ICONS: Record<Exclude<VerificationState, 'none'>, IconName> = {
  approved: 'verificado',
  pending: 'calendario',
  rejected: 'alerta',
  underage: 'candado',
};

/** Resultado de la verificación (m-nuc-kyc-estado). */
export default function VerificacionEstado() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ verification: string; volver?: string }>();
  const parsed = VerificationStateSchema.safeParse(params.verification);
  const state = parsed.success && parsed.data !== 'none' ? parsed.data : 'pending';
  const retry = state === 'rejected';

  return (
    <Screen
      header={<ScreenHeader title={t('kyc.stateTitle')} leading={<BackButton />} />}
      footer={
        <Button
          label={t(retry ? 'kyc.retry' : 'common.continue')}
          block
          onPress={() =>
            router.replace(
              retry
                ? { pathname: '/verificacion', params: { volver: params.volver } }
                : verificationExit(params.volver),
            )
          }
        />
      }
    >
      <EmptyState
        icon={ICONS[state]}
        title={t(`kyc.${state}`)}
        text={t(`kyc.${state}Text`, { pillars: pillarList(t, VERIFIED_PILLARS) })}
      />
    </Screen>
  );
}
