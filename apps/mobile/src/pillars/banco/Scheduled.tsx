import type { ScheduledPayment } from '@lumen/contracts';
import {
  announce,
  Avatar,
  Badge,
  Button,
  EmptyState,
  ListItem,
  StatusText,
  space,
  useTheme,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { unlessGone } from '@/api/unlessGone';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { dayFromToday } from '@/shell/calendarDay';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { euroText } from '@/shell/euroCents';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { NotMeAlert } from './NotMeAlert';
import { personName } from './useMovementText';

/** Qué pasa con la fecha: ya no se intentará, se vuelve a intentar (ya ha pasado) o es la próxima. */
const stateOf = (item: ScheduledPayment) =>
  item.ended ? 'ended' : item.lastFailed && item.nextOn <= dayFromToday(0) ? 'retrying' : 'next';

function ScheduledRow({
  item,
  name,
  last,
  onCancel,
}: {
  item: ScheduledPayment;
  name: string;
  last: boolean;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium', timeZone: 'UTC' });
  const { person } = item;
  return (
    <View
      style={{
        gap: space[2],
        paddingBottom: space[3],
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: colors.border,
      }}
    >
      <ListItem
        leading={<Avatar name={name} verified={person?.verified ?? false} />}
        title={name}
        amount={euros(item.amountCents)}
        subtitle={[
          t(`banco.scheduled.${stateOf(item)}`, { date: date(`${item.nextOn}T12:00:00Z`) }),
          t(`banco.scheduled.every.${item.every}`),
        ].join(' · ')}
        fullText
        last
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[2] }}>
        {item.lastFailed ? <Badge label={t('banco.scheduled.failed')} tone="danger" /> : null}
        {item.ended && person ? (
          <Button
            label={t('banco.scheduled.payNow')}
            accessibilityLabel={t('banco.payTo', { name, amount: euros(item.amountCents) })}
            small
            onPress={() =>
              router.push({
                pathname: '/banco/importe',
                params: {
                  para: person.accountId,
                  importe: euroText(item.amountCents),
                  concepto: item.concept,
                  programado: item.id,
                },
              })
            }
          />
        ) : null}
        <Button
          label={t(item.ended ? 'banco.scheduled.remove' : 'banco.cancel')}
          variant="secondary"
          small
          accessibilityLabel={t(
            item.ended ? 'banco.scheduled.removeTo' : 'banco.scheduled.cancelTo',
            { name },
          )}
          onPress={onCancel}
        />
      </View>
    </View>
  );
}

/**
 * Pagos programados (BAN-40): los que vienen, con su fecha, y cancelar. Uno que no se pudo cobrar
 * lo dice; el siguiente se intenta en su fecha.
 */
export default function Scheduled() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(bancoApi.scheduled);
  const [cancelling, setCancelling] = useState<ScheduledPayment | null>(null);
  const cancel = async (item: ScheduledPayment) => {
    await unlessGone(bancoApi.cancelScheduled(item.id));
    announce(t('banco.said.cancelled'));
    setCancelling(null);
    await reload();
  };
  const remove = useAction(cancel);
  const name = (item: ScheduledPayment) =>
    item.person ? personName(item.person) : t('banco.someone');
  const list = data?.scheduled ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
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
      <NotMeAlert />
      {data && !list.length ? (
        <EmptyState
          icon="reloj"
          title={t('banco.scheduled.none')}
          text={t('banco.scheduled.noneText')}
        />
      ) : null}
      <StatusText message={remove.error} />
      <View>
        {list.map((item, i) => (
          <ScheduledRow
            key={item.id}
            item={item}
            name={name(item)}
            last={i === list.length - 1}
            // Quitar uno que ya no se va a intentar no para nada: no hace falta confirmarlo.
            onCancel={() => (item.ended ? void remove.run(item) : setCancelling(item))}
          />
        ))}
      </View>
      {cancelling ? (
        <ConfirmSheet
          title={t('banco.scheduled.cancelTo', { name: name(cancelling) })}
          text={t('banco.scheduled.cancelText')}
          confirmLabel={t('banco.scheduled.cancelConfirm')}
          cancelLabel={t('banco.scheduled.keep')}
          onConfirm={() => cancel(cancelling)}
          onClose={() => setCancelling(null)}
        />
      ) : null}
    </Screen>
  );
}
