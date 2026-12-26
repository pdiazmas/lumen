import type { PendingRecovery } from '@lumen/contracts';
import { Button, SecurityAlert, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { safetyApi } from '@/api/safety';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useFormatDate } from '@/shell/useFormatDate';

/**
 * Aviso de que alguien está recuperando la cuenta, y cómo pararlo. Si no queda ningún contacto de
 * antes, la sesión podría ser robada: solo la para el equipo.
 */
export function RecoveryAlert({
  recovery,
  onChange,
}: {
  recovery?: PendingRecovery;
  onChange: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const cancel = useConfirmedAction(
    async () => {
      await safetyApi.cancelRecovery();
      await onChange();
    },
    { FORBIDDEN: 'safety.recoveryOldContact', CONFLICT: 'safety.recoveryTooLate' },
  );
  if (!recovery?.pending) return null;
  const locked = recovery.canCancel === false;
  return (
    <>
      <SecurityAlert
        tone="danger"
        icon="alerta"
        title={t('safety.recoveryPending')}
        text={t(locked ? 'safety.recoveryLockedText' : 'safety.recoveryPendingText', {
          date: date(recovery.readyAt!),
        })}
        actions={
          <Button
            label={t(locked ? 'support.contact' : 'safety.recoveryCancel')}
            variant="solid"
            small
            loading={cancel.busy}
            onPress={() => (locked ? router.push('/ayuda/nuevo') : void cancel.run())}
          />
        }
      />
      <StatusText variant="bodySm" message={cancel.error} />
      {cancel.sheet}
    </>
  );
}
