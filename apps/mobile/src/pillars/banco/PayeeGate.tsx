import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/shell/Screen';
import { OpenAccount } from './OpenAccount';
import type { usePayee } from './usePayee';

/**
 * Lo que se ve en vez del pago mientras carga o si no se puede: la otra persona no usa Banco
 * (AUD-04), falta la cuenta propia (R9B-02) o la propia no puede pagar (R10B-01).
 */
export function PayeeGate({
  header,
  payee: { data, failed, missing, reload },
}: {
  header: ReactNode;
  payee: ReturnType<typeof usePayee>;
}) {
  const { t } = useTranslation();
  const status = failed ? null : data?.status;
  if (status && !status.account) {
    return <OpenAccount status={status} onOpened={() => void reload()} />;
  }
  return (
    <Screen
      header={header}
      onRefresh={reload}
      failed={failed && !missing}
      loading={!data && !failed}
    >
      {missing ? (
        <EmptyState icon="banco" title={t('banco.payeeNoBank')} text={t('banco.payeeNoBankText')} />
      ) : null}
      {status?.restricted ? (
        <EmptyState
          icon="banco"
          title={t('banco.cashOut.restricted')}
          text={t('banco.cashOut.restrictedText')}
          action={
            <Button label={t('banco.cashOut.title')} onPress={() => router.push('/banco/sacar')} />
          }
        />
      ) : null}
      {status && !status.restricted ? (
        <EmptyState
          icon="banco"
          title={t('banco.cashOut.unverified')}
          text={t('banco.cashOut.unverifiedText')}
          action={
            <Button
              label={t('banco.verifyFirst')}
              onPress={() =>
                router.push({ pathname: '/verificacion', params: { volver: '/banco' } })
              }
            />
          }
        />
      ) : null}
    </Screen>
  );
}
