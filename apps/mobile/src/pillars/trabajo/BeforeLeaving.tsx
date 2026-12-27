import type { WorkContract } from '@lumen/contracts';
import { ListItem, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { trabajoApi } from './api';

/** Al borrar la cuenta: los turnos que hay que pagar antes y los que ya no se podrían cobrar. */
export default function BeforeLeaving() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { data } = useFocusedResource(trabajoApi.settlement);
  const sum = (contracts: WorkContract[]) => ({
    count: contracts.length,
    amount: euros(contracts.reduce((total, { totalCents }) => total + (totalCents ?? 0), 0)),
  });
  if (!data || !Object.values(data).some((contracts) => contracts.length)) return null;
  return (
    <>
      {data.toPay.length ? (
        <SecurityAlert
          tone="danger"
          title={t('trabajo.leaving.owe', sum(data.toPay))}
          text={t('trabajo.leaving.oweText')}
        />
      ) : null}
      {data.toWait.length ? (
        <SecurityAlert
          tone="warning"
          title={t('trabajo.leaving.wait', sum(data.toWait))}
          text={t('trabajo.leaving.waitText')}
        />
      ) : null}
      {data.toCollect.length ? (
        <SecurityAlert
          tone="warning"
          title={t('trabajo.leaving.due', sum(data.toCollect))}
          text={t('trabajo.leaving.dueText')}
        />
      ) : null}
      <ListItem
        icon="trabajo"
        title={t('trabajo.leaving.title')}
        chevron
        last
        onPress={() => router.push('/trabajo/pendientes')}
      />
    </>
  );
}
