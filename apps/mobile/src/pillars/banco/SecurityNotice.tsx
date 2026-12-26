import { Button, SecurityAlert } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { useSecurity } from './useSecurity';

/**
 * Seguridad de la cuenta en la portada de Banco: envíos parados por sospecha de fraude, con
 * «He sido yo» (BAN-32), y la confirmación de que una llamada es del equipo de LUMEN (BAN-31). Que nadie
 * de LUMEN llama se dice en su propia pantalla.
 * Si el estado no carga no se pinta nada: el propio pago avisa de que los envíos están parados.
 */
export function SecurityNotice() {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const { heldUntil, calling, reload } = useSecurity();
  const release = useConfirmedAction(
    async () => {
      await bancoApi.releaseHold();
      reload();
    },
    undefined,
    { reason: 'banco.confirmFor.release' },
  );
  return (
    <>
      {heldUntil ? (
        <SecurityAlert
          tone="danger"
          title={t('banco.security.heldTitle')}
          text={release.error ?? t('banco.security.heldText', { time: time(heldUntil) })}
          actions={
            <Button
              label={t('banco.security.itWasMe')}
              small
              variant="secondary"
              loading={release.busy}
              onPress={() => void release.run()}
            />
          }
        />
      ) : null}
      {calling ? (
        <SecurityAlert
          tone="success"
          icon="telefono"
          title={t('banco.security.callTitle')}
          text={t('banco.security.callText')}
        />
      ) : null}
      {release.sheet}
    </>
  );
}
