import { announce, Badge, Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { StatGrid } from '@/shell/StatGrid';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';

/**
 * Suscripciones (BAN-08): los cargos con tarjeta que se repiten, lo que cuestan al año y bloquear
 * el comercio para que el siguiente cargo se rechace (BAN-07).
 */
export default function Subscriptions() {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium' });
  const { data, failed, reload } = useFocusedResource(bancoApi.subscriptions);
  const [blocking, setBlocking] = useState<string | null>(null);
  const block = async (merchant: string) => {
    await bancoApi.blockMerchant(merchant);
    announce(t('banco.merchantBlocked', { merchant }));
    setBlocking(null);
    await reload();
  };
  const list = data?.subscriptions ?? [];
  // Lo bloqueado ya no va a cobrar: no cuenta ni en el total ni en el número.
  const active = list.filter((item) => !item.blocked);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.subs.title')} leading={<BackButton />} />}
    >
      {data && !list.length ? (
        <EmptyState icon="tarjeta" title={t('banco.subs.none')} text={t('banco.subs.noneText')} />
      ) : null}
      {list.length ? (
        <StatGrid
          stats={[
            { label: t('banco.subs.perYear'), value: euros(data?.yearlyCents ?? 0) },
            { label: t('banco.subs.count'), value: String(active.length) },
          ]}
        />
      ) : null}
      <View>
        {list.map((item, i) => (
          <ListItem
            key={`${item.merchant}:${item.amountCents}:${item.nextOn}`}
            icon="tarjeta"
            title={item.merchant}
            subtitle={[
              `${euros(item.amountCents)} · ${t(`banco.scheduled.every.${item.every}`)}`,
              ...(item.previousCents
                ? [t('banco.subs.before', { amount: euros(item.previousCents) })]
                : []),
              t('banco.scheduled.next', { date: date(`${item.nextOn}T12:00:00Z`) }),
            ].join(' · ')}
            trailing={
              item.blocked ? (
                <Badge label={t('banco.subs.blocked')} tone="danger" />
              ) : (
                <Button
                  label={t('banco.subs.block')}
                  variant="ghost"
                  small
                  accessibilityLabel={t('banco.subs.blockTo', { merchant: item.merchant })}
                  onPress={() => setBlocking(item.merchant)}
                />
              )
            }
            fullText
            last={i === list.length - 1}
          />
        ))}
      </View>
      {list.length ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('banco.subs.help')}
        </Text>
      ) : null}
      {active.length < list.length ? (
        <Button
          label={t('banco.blockedMerchants')}
          variant="ghost"
          onPress={() => router.push('/banco/comercios')}
        />
      ) : null}
      {blocking ? (
        <ConfirmSheet
          title={t('banco.subs.blockTo', { merchant: blocking })}
          text={[
            t('banco.blockMerchantText', { merchant: blocking }),
            ...(list.filter((item) => item.merchant === blocking).length > 1
              ? [t('banco.subs.blocksAll')]
              : []),
          ].join(' ')}
          messages={{ CONFLICT: 'banco.tooManyBlocks' }}
          onConfirm={() => block(blocking)}
          onClose={() => setBlocking(null)}
        />
      ) : null}
    </Screen>
  );
}
