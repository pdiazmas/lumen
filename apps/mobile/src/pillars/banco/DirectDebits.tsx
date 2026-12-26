import { announce, Button, EmptyState, SecurityAlert, StatusText } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction, type ErrorMessages } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { newOperationKey } from '@/purchases/useMoneyAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';
import { DebitList } from './DebitList';
import { Mandates } from './Mandates';

/** El recibo de prueba no entra si se le ha quitado el permiso a quien lo pasa. */
const SAMPLE_BLOCKED: ErrorMessages = { FORBIDDEN: 'banco.debits.notAllowed' };

/** Recibo sintético para probar la pantalla con el banco simulado. */
const SAMPLE = { creditor: 'Aigües de Lleida', amountCents: 1850 };

/**
 * Recibos domiciliados (BAN-39): quién puede pasar recibos, quitarle o devolverle el permiso y
 * devolver un recibo en plazo. Devolver pide confirmar: el dinero vuelve y la empresa lo sabrá.
 */
export default function DirectDebits() {
  const { t } = useTranslation();
  const load = useCallback(async () => {
    const [list, status] = await Promise.all([bancoApi.debits(), bancoApi.status()]);
    return { ...list, sandbox: status.sandbox };
  }, []);
  const { data, failed, reload } = useFocusedResource(load);
  const change = useAction(async (action: () => Promise<unknown>) => {
    await action();
    await reload();
  }, SAMPLE_BLOCKED);
  const mandates = data?.mandates ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.debits.title')} leading={<BackButton />} />}
    >
      {data && !mandates.length ? (
        <EmptyState
          icon="recibo"
          title={t('banco.debits.none')}
          text={t('banco.debits.noneText')}
        />
      ) : null}
      <StatusText message={change.error} />
      <Mandates
        mandates={mandates}
        onToggle={(mandate) =>
          void change.run(async () => {
            await bancoApi.setMandate(mandate.id, !mandate.allowed);
            const said = mandate.allowed ? 'banco.said.mandateOff' : 'banco.said.mandateOn';
            announce(t(said, { name: mandate.creditor }));
          })
        }
      />
      <DebitList debits={data?.debits ?? []} onReturned={reload} />
      {data?.sandbox ? (
        <SecurityAlert
          tone="info"
          title={t('banco.debits.sampleTitle')}
          text={t('banco.debits.sampleText')}
          actions={
            <Button
              label={t('banco.debits.sample')}
              variant="secondary"
              small
              loading={change.busy}
              onPress={() =>
                void change.run(() =>
                  bancoApi.simulateDebit({ ...SAMPLE, idempotencyKey: newOperationKey() }),
                )
              }
            />
          }
        />
      ) : null}
    </Screen>
  );
}
