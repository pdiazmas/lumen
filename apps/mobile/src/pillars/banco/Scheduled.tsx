import type { ScheduledPayment } from '@lumen/contracts';
import { Avatar, Badge, Button, EmptyState, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { dayFromToday } from '@/shell/calendarDay';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { personName } from './useMovementText';

/** Falló en su fecha y se vuelve a intentar: esa fecha ya ha pasado, no es la próxima. */
const isRetrying = (item: ScheduledPayment) => item.lastFailed && item.nextOn <= dayFromToday(0);

/**
 * Pagos programados (BAN-40): los que vienen, con su fecha, y cancelar. Uno que no se pudo cobrar
 * lo dice; el siguiente se intenta en su fecha.
 */
export default function Scheduled() {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium' });
  const { data, failed, reload } = useFocusedResource(bancoApi.scheduled);
  const [cancelling, setCancelling] = useState<ScheduledPayment | null>(null);
  const cancel = async (item: ScheduledPayment) => {
    await bancoApi.cancelScheduled(item.id);
    setCancelling(null);
    await reload();
  };
  const name = (item: ScheduledPayment) =>
    item.person ? personName(item.person) : t('banco.someone');
  const list = data?.scheduled ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('banco.scheduled.title')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('banco.scheduled.add')}
          icon="anadir"
          variant="primary"
          block
          onPress={() => router.push({ pathname: '/banco/enviar', params: { modo: 'programar' } })}
        />
      }
    >
      {data && !list.length ? (
        <EmptyState
          icon="reloj"
          title={t('banco.scheduled.none')}
          text={t('banco.scheduled.noneText')}
        />
      ) : null}
      <View>
        {list.map((item, i) => (
          <ListItem
            key={item.id}
            leading={<Avatar name={name(item)} verified={item.person?.verified ?? false} />}
            title={name(item)}
            amount={euros(item.amountCents)}
            subtitle={[
              t(`banco.scheduled.every.${item.every}`),
              t(isRetrying(item) ? 'banco.scheduled.retrying' : 'banco.scheduled.next', {
                date: date(`${item.nextOn}T12:00:00Z`),
              }),
            ].join(' · ')}
            trailing={
              <View style={{ alignItems: 'flex-end' }}>
                {item.lastFailed ? (
                  <Badge label={t('banco.scheduled.failed')} tone="danger" />
                ) : null}
                <Button
                  label={t('banco.cancel')}
                  variant="ghost"
                  small
                  accessibilityLabel={t('banco.scheduled.cancelTo', { name: name(item) })}
                  onPress={() => setCancelling(item)}
                />
              </View>
            }
            last={i === list.length - 1}
          />
        ))}
      </View>
      {cancelling ? (
        <ConfirmSheet
          title={t('banco.scheduled.cancelTo', { name: name(cancelling) })}
          text={t('banco.scheduled.cancelText')}
          onConfirm={() => cancel(cancelling)}
          onClose={() => setCancelling(null)}
        />
      ) : null}
    </Screen>
  );
}
