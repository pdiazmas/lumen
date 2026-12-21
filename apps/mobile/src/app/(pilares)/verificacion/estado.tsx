import type { VerificationState } from '@lumen/contracts';
import { Button, EmptyState, type IconName } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { pillarList, VERIFIED_PILLARS } from '@/pillars/names';
import { verificationExit } from '@/features/kyc/exit';
import { useSession } from '@/state/session';

const ICONS: Record<Exclude<VerificationState, 'none'>, IconName> = {
  approved: 'verificado',
  pending: 'calendario',
  rejected: 'alerta',
  underage: 'candado',
};

/** Resultado de la verificación (m-nuc-kyc-estado), según la cuenta y no según el enlace. */
export default function VerificacionEstado() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ volver?: string }>();
  const state = useSession((s) => s.account?.verification ?? 'none');
  if (state === 'none')
    return <Redirect href={{ pathname: '/verificacion', params: { volver: params.volver } }} />;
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
