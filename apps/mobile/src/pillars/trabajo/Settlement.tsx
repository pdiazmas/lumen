import { EmptyState, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { trabajoApi } from './api';
import { ContractList } from './Contracts';

/** Turnos hechos y sin pagar, para dejarlos resueltos antes de borrar la cuenta (NUC-14). */
export default function Settlement() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(trabajoApi.settlement);
  const none = data && !data.toPay.length && !data.toWait.length && !data.toCollect.length;
  return (
    <Screen
      onRefresh={reload}
      header={<ScreenHeader title={t('trabajo.leaving.title')} leading={<BackButton />} />}
    >
      {none ? (
        <EmptyState
          icon="confirmar"
          title={t('trabajo.leaving.none')}
          text={t('trabajo.leaving.noneText')}
        />
      ) : null}
      <ContractList
        title={t('trabajo.leaving.toPay')}
        contracts={data?.toPay ?? null}
        failed={failed}
        onChanged={() => void reload()}
      />
      {data?.toWait.length ? (
        <>
          <ContractList
            title={t('trabajo.leaving.toWait')}
            contracts={data.toWait}
            failed={failed}
            onChanged={() => void reload()}
          />
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.leaving.waitText')}
          </Text>
        </>
      ) : null}
      {data ? (
        <ContractList
          title={t('trabajo.leaving.toCollect')}
          contracts={data.toCollect}
          failed={failed}
          onChanged={() => void reload()}
        />
      ) : null}
    </Screen>
  );
}
