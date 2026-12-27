import type { DisputeStatus } from '@lumen/contracts';
import { Badge, EmptyState, ListItem, SecurityAlert, type BadgeTone } from '@lumen/ui';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';

const TONE: Record<DisputeStatus, BadgeTone> = {
  abierta: 'warning',
  aceptada: 'success',
  rechazada: 'danger',
};

const load = async () => {
  const [{ disputes }, { sandbox }] = await Promise.all([bancoApi.disputes(), bancoApi.status()]);
  return { disputes, sandbox };
};

/** Reclamaciones de cargos de tarjeta (BAN-33): cada una con su estado. Se abren desde el cargo. */
export default function Disputes() {
  const { t } = useTranslation();
  const router = useRouter();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium' });
  const { data, failed, reload } = useFocusedResource(load);
  const list = data?.disputes ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.dispute.title')} leading={<BackButton />} />}
    >
      {data && !list.length ? (
        <EmptyState
          icon="escudo-alerta"
          title={t('banco.dispute.none')}
          text={t('banco.dispute.noneText')}
        />
      ) : null}
      {data?.sandbox && list.length ? (
        <SecurityAlert
          tone="info"
          title={t('banco.sandboxTitle')}
          text={t('banco.dispute.sandbox')}
        />
      ) : null}
      <View>
        {list.map((item, i) => (
          <ListItem
            key={item.id}
            icon="escudo-alerta"
            title={item.merchant}
            amount={euros(item.amountCents)}
            subtitle={`${t(`banco.dispute.reason.${item.reason}`)} · ${date(item.at)}`}
            trailing={
              <Badge label={t(`banco.dispute.status.${item.status}`)} tone={TONE[item.status]} />
            }
            last={i === list.length - 1}
            onPress={() =>
              router.push({ pathname: '/banco/movimiento/[id]', params: { id: item.movementId } })
            }
          />
        ))}
      </View>
    </Screen>
  );
}
