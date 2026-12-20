import type { RecoveryStatus } from '@lumen/contracts';
import { Button, EmptyState } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { completeSignIn } from '@/api/completeSignIn';
import { recoveryApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { AuthScreen } from '@/shell/AuthScreen';
import { useFormatDate } from '@/shell/useFormatDate';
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
  const load = useCallback(loadStatus, []);
  const { data, reload } = useResource(load);
  const enter = useAction(async (recoveryId: string) => {
    const result = await recoveryApi.finish(recoveryId);
    await recoveryStorage.clear();
    await completeSignIn(result);
  });

  const view = (() => {
    if (!data) return { icon: 'alerta' as const, title: t('safety.recoverNone') };
    if (data.status === 'ready')
      return { icon: 'verificado' as const, title: t('safety.recoverReady') };
    if (data.status === 'waiting')
      return {
        icon: 'calendario' as const,
        title: t('safety.recoverWaitTitle'),
        text: t('safety.recoverWaiting', { date: date(data.readyAt!) }),
      };
    return { icon: 'alerta' as const, title: t('safety.recoverRejected') };
  })();

  const footer =
    data?.status === 'ready' ? (
      <Button
        label={t('safety.recoverEnter')}
        block
        loading={enter.busy}
        onPress={() => void enter.run(data.recoveryId)}
      />
    ) : undefined;

  return (
    <AuthScreen title={t('safety.recoverTitle')} footer={footer}>
      <EmptyState
        icon={view.icon}
        title={view.title}
        text={view.text}
        action={
          data?.status === 'waiting' ? (
            <Button
              label={t('safety.recoverCheck')}
              variant="secondary"
              onPress={() => void reload()}
            />
          ) : undefined
        }
      />
    </AuthScreen>
  );
}
