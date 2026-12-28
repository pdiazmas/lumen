import type { RecoveryStatus } from '@lumen/contracts';
import { Button, EmptyState, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { completeSignIn } from '@/api/completeSignIn';
import { recoveryApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { CheckAgain } from '@/features/access/CheckAgain';
import { AuthScreen } from '@/shell/AuthScreen';
import { LoadError } from '@/shell/LoadError';
import { useFormatDate } from '@/shell/useFormatDate';
import { limitedHome } from '@/state/limits';
import { recoveryStorage } from '@/state/tokenStorage';

const loadStatus = async (): Promise<(RecoveryStatus & { recoveryId: string }) | null> => {
  const saved = await recoveryStorage.load();
  return saved
    ? { ...(await recoveryApi.status(saved.recoveryId)), recoveryId: saved.recoveryId }
    : null;
};

/** Espera de 24 horas de la recuperación y entrada cuando termina (NUC-14). */
export default function RecuperarEspera() {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const load = useCallback(async () => ({ recovery: await loadStatus() }), []);
  const { data, failed, reload } = useFocusedResource(load);
  const enter = useAction(
    async (recoveryId: string) => {
      const result = await recoveryApi.finish(recoveryId);
      await recoveryStorage.clear();
      await completeSignIn(result);
      // La cuenta sigue atada al correo o al teléfono de antes: es el momento de cambiarlo.
      if (!limitedHome(result.status === 'authenticated' ? result.account : null))
        router.push({ pathname: '/ajustes/contacto', params: { recuperada: '1' } });
    },
    { FORBIDDEN: 'safety.recoverClosed' },
  );
  const restart = async () => {
    await recoveryStorage.clear();
    router.replace('/recuperar/identidad');
  };
  const recovery = data?.recovery;

  const view = (() => {
    if (!recovery) return { icon: 'alerta' as const, title: t('safety.recoverNone') };
    if (recovery.status === 'ready')
      return { icon: 'verificado' as const, title: t('safety.recoverReady') };
    if (recovery.status === 'waiting' && !recovery.readyAt)
      return {
        icon: 'calendario' as const,
        title: t('safety.recoverReviewTitle'),
        text: t('safety.recoverReviewText'),
      };
    if (recovery.status === 'waiting')
      return {
        icon: 'calendario' as const,
        title: t('safety.recoverWaitTitle'),
        text: t('safety.recoverWaiting', { date: date(recovery.readyAt!) }),
      };
    if (recovery.status === 'rejected')
      return {
        icon: 'alerta' as const,
        title: t('safety.recoverRejected'),
        text: t('safety.recoverRejectedText'),
      };
    return { icon: 'alerta' as const, title: t('safety.recoverClosed') };
  })();

  const action = (() => {
    if (recovery?.status === 'ready') return undefined;
    // Con otra clave al aprobarla el equipo: ya no «sigue igual».
    if (recovery?.status === 'waiting')
      return (
        <CheckAgain key={recovery.readyAt ? 'approved' : 'review'} check={reload} failed={failed} />
      );
    return (
      <Button label={t('auth.startAgain')} variant="secondary" onPress={() => void restart()} />
    );
  })();

  return (
    <AuthScreen
      title={t('safety.recoverTitle')}
      footer={
        recovery?.status === 'ready' ? (
          <Button
            label={t('safety.recoverEnter')}
            block
            loading={enter.busy}
            onPress={() => void enter.run(recovery.recoveryId)}
          />
        ) : undefined
      }
    >
      {/* Sin red no se dice que no hay ninguna: quien lo lea empezaría otra, con otras 24 horas. */}
      {failed && !data ? <LoadError onRetry={reload} /> : null}
      {data ? (
        <EmptyState icon={view.icon} title={view.title} text={view.text} action={action} />
      ) : null}
      <StatusText variant="bodySm" message={enter.error} />
    </AuthScreen>
  );
}
