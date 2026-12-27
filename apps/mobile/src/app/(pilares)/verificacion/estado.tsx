import type { VerificationState } from '@lumen/contracts';
import { Button, EmptyState, type IconName } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { refreshAccount } from '@/api/refreshAccount';
import { useFocusedResource } from '@/api/useFocusedResource';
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
  // Mientras se mira, el equipo puede decidirla: se vuelve a preguntar al entrar y al tirar.
  const { reload } = useFocusedResource(refreshAccount);
  const state = useSession((s) => s.account?.verification ?? 'none');
  if (state === 'none')
    return <Redirect href={{ pathname: '/verificacion', params: { volver: params.volver } }} />;
  const retry = state === 'rejected';

  return (
    <Screen
      onRefresh={reload}
      header={<ScreenHeader title={t('kyc.stateTitle')} leading={<BackButton />} />}
      footer={
        <Button
          label={t(retry ? 'kyc.retry' : 'common.continue')}
          block
          onPress={() =>
            retry
              ? router.replace({ pathname: '/verificacion', params: { volver: params.volver } })
              : // A la pantalla que lo pidió, que sigue debajo: «Atrás» no vuelve a la verificación.
                router.dismissTo(verificationExit(params.volver))
          }
        />
      }
    >
      <EmptyState
        icon={ICONS[state]}
        title={t(`kyc.${state}`)}
        text={t(`kyc.${state}Text`, { pillars: pillarList(t, VERIFIED_PILLARS) })}
        action={
          state === 'underage' ? (
            <Button
              label={t('support.title')}
              variant="secondary"
              onPress={() => router.push('/ayuda')}
            />
          ) : undefined
        }
      />
    </Screen>
  );
}
