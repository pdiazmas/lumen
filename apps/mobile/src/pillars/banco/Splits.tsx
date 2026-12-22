import type { MoneyRequestStatus, Split } from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, Text, space, type BadgeTone } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { CardHeading } from '@/shell/CardHeading';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { personName } from './useMovementText';

const TONE: Record<MoneyRequestStatus, BadgeTone> = {
  pendiente: 'warning',
  pagada: 'success',
  rechazada: 'danger',
  cancelada: 'neutral',
};

function SplitCard({ split }: { split: Split }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate();
  const paid = split.shares.filter((share) => share.status === 'pagada').length;
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={split.concept}
          subtitle={`${date(split.at)} · ${t('banco.splitEach', { amount: euros(split.shareCents) })}`}
          trailing={<Text variant="titleMd">{euros(split.totalCents)}</Text>}
        />
        <Text variant="bodySm" tone="inkMuted">
          {t('banco.splitPaid', { paid, count: split.shares.length })}
        </Text>
        {split.shares.map((share) => (
          <View
            key={share.person.accountId}
            style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Text>{personName(share.person)}</Text>
            <Badge label={t(`banco.requestStatus.${share.status}`)} tone={TONE[share.status]} />
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Mis gastos divididos y quién ha pagado ya su parte (BAN-12). */
export default function Splits() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(bancoApi.splits);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('banco.splits')} leading={<BackButton />} />}
      footer={
        <Button label={t('banco.splitTitle')} block onPress={() => router.push('/banco/dividir')} />
      }
    >
      {data?.splits.map((split) => (
        <SplitCard key={split.id} split={split} />
      ))}
      {data && !data.splits.length ? (
        <EmptyState icon="compartir" title={t('banco.noSplits')} text={t('banco.noSplitsText')} />
      ) : null}
    </Screen>
  );
}
