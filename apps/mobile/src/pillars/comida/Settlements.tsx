import { ISSUE_WINDOW_HOURS, SETTLEMENT_COMMISSION_PERCENT } from '@lumen/contracts';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  KeyValue,
  ListItem,
  StatusText,
  Text,
  space,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useGrowingList } from '@/api/useGrowingList';
import { ACCOUNT_AND_BACK } from '@/purchases/usePayButton';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { commissionInvoice } from './ticket';

/**
 * Cobros del restaurante (COM-29, EMP-04): lo que ya se puede cobrar, cobrarlo en la cuenta de
 * Banco y, de cada liquidación, la factura de la comisión de LUMEN para compartir.
 */
export default function Settlements() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium' });
  const list = useGrowingList(
    useCallback(
      async (before?: string) => {
        const { settlements, ...rest } = await comidaApi.settlements(id, before);
        return { items: settlements, ...rest };
      },
      [id],
    ),
  );
  const { first: data, failed, missing, reload } = list;
  const settlements = list.items ?? [];
  const [confirming, setConfirming] = useState(false);
  const collect = useAction(async () => {
    setConfirming(false);
    try {
      await comidaApi.settle(id);
    } finally {
      await reload();
    }
  });
  const pending = data?.pending;
  /** Ya liquidado, pero sin ingresar: sigue por cobrar. */
  const stuck = settlements.filter((settlement) => !settlement.paid);
  const owed = stuck.reduce((sum, { netCents }) => sum + netCents, pending?.netCents ?? 0);
  const owedOrders = stuck.reduce((sum, row) => sum + row.orders, pending?.orders ?? 0);
  const needsAccount = collect.errorCode === 'NOT_FOUND';
  /** Lo vendido que aún no se puede cobrar, y por qué. */
  const held = (['waiting', 'disputed'] as const).flatMap((key) => {
    const sum = data?.[key];
    return sum?.orders ? [{ key, amount: euros(sum.netCents) }] : [];
  });
  const amount = euros(owed);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      missing={missing && !data}
      header={<ScreenHeader title={t('comida.settle.title')} leading={<BackButton />} />}
      footer={
        needsAccount ? (
          <Button
            label={t('purchase.openAccount')}
            variant="primary"
            block
            onPress={() => {
              // A la vuelta ya se puede cobrar.
              collect.reset();
              router.push(ACCOUNT_AND_BACK);
            }}
          />
        ) : owedOrders ? (
          <Button
            label={t('comida.settle.collect', { amount })}
            variant="primary"
            block
            loading={collect.busy}
            onPress={() => setConfirming(true)}
          />
        ) : undefined
      }
    >
      {pending ? (
        <Card>
          <View style={{ gap: space[1] }}>
            <Text variant="bodySm" tone="inkMuted">
              {[data?.restaurantName, t('comida.settle.pending')].filter(Boolean).join(' · ')}
            </Text>
            <Text variant="amountXl">{amount}</Text>
            <Text variant="bodySm" tone="inkMuted">
              {t('comida.settle.pendingOrders', { count: owedOrders })}
            </Text>
          </View>
        </Card>
      ) : null}
      {data?.more ? <Text>{t('comida.settle.batch')}</Text> : null}
      {held.length ? (
        <View>
          {held.map((sum, i) => (
            <KeyValue
              key={sum.key}
              label={t(`comida.settle.${sum.key}`)}
              value={sum.amount}
              last={i === held.length - 1}
            />
          ))}
        </View>
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {t('comida.settle.pendingHelp', {
          hours: ISSUE_WINDOW_HOURS,
          percent: SETTLEMENT_COMMISSION_PERCENT,
        })}
      </Text>
      <StatusText message={needsAccount ? t('comida.settle.needAccount') : collect.error} />
      {data && settlements.length ? (
        <ListSection title={t('comida.settle.history')}>
          {settlements.map((settlement, i) => (
            <ListItem
              key={settlement.id}
              title={`${date(settlement.createdAt)} · ${euros(settlement.netCents)}`}
              subtitle={[
                t('comida.settle.row', {
                  count: settlement.orders,
                  commission: euros(settlement.commissionCents),
                }),
                settlement.shippingCents &&
                  t('comida.settle.rowShipping', { amount: euros(settlement.shippingCents) }),
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={
                settlement.paid ? (
                  <IconButton
                    icon="compartir"
                    label={t('comida.settle.shareInvoice', { date: date(settlement.createdAt) })}
                    onPress={() =>
                      void Share.share({
                        message: commissionInvoice(data.restaurantName ?? '', settlement, {
                          t,
                          euros,
                          date,
                        }),
                      })
                    }
                  />
                ) : (
                  <Badge label={t('comida.settle.unpaid')} tone="warning" />
                )
              }
              last={i === settlements.length - 1}
            />
          ))}
        </ListSection>
      ) : null}
      <LoadMore {...list} />
      {data && !settlements.length ? (
        <EmptyState
          icon="banco"
          title={t('comida.settle.none')}
          text={t('comida.settle.noneText')}
        />
      ) : null}
      {confirming ? (
        <ConfirmSheet
          title={t('comida.settle.collect', { amount })}
          text={t('comida.settle.collectText')}
          onConfirm={() => collect.run()}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </Screen>
  );
}
