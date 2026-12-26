import { EmptyState, IconButton, Text } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { Details } from './Details';
import { useMonthLabel } from './Insights';
import { formatIban, monthsAgo } from './money';
import { MovementRow } from './MovementRow';
import { useBalance } from './useBalance';
import { useMovementText } from './useMovementText';

/**
 * Extracto de un mes (BAN-35): saldo al empezar, movimientos y saldo al acabar. Se comparte como
 * texto con la hoja del sistema; el documento firmado llegará con la entidad real.
 */
export default function Statement() {
  const { t } = useTranslation();
  const euros = useEuros();
  const monthLabel = useMonthLabel();
  const date = useFormatDate({ day: '2-digit', month: '2-digit' });
  const text = useMovementText();
  const { spoken } = useBalance();
  const { mes } = useLocalSearchParams<{ mes?: string }>();
  const month = mes ?? monthsAgo(0);
  const { data, failed, reload } = useResource(
    useCallback(() => bancoApi.statement(month), [month]),
  );
  const share = () => {
    if (!data) return;
    const lines = data.movements.map((movement) => {
      const shown = text(movement);
      return `${date(movement.at)}  ${shown.amount}  ${shown.title}`;
    });
    const message = [
      `${t('banco.statement')} · ${monthLabel(month)}`,
      formatIban(data.iban),
      `${t('banco.opening')}: ${euros(data.openingCents)}`,
      ...lines,
      `${t('banco.closing')}: ${euros(data.closingCents)}`,
    ].join('\n');
    void Share.share({ message });
  };
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={
        <ScreenHeader
          title={t('banco.statement')}
          leading={<BackButton />}
          actions={
            data ? (
              <IconButton icon="compartir" label={t('banco.shareStatement')} onPress={share} />
            ) : undefined
          }
        />
      }
    >
      {data ? (
        <>
          <Text variant="titleLg" accessibilityRole="header">
            {monthLabel(month)}
          </Text>
          <Details
            rows={[
              { label: t('banco.iban'), value: formatIban(data.iban) },
              { label: t('banco.opening'), value: spoken(data.openingCents) },
              { label: t('banco.closing'), value: spoken(data.closingCents) },
            ]}
          />
          <View>
            {data.movements.map((movement, i) => (
              <MovementRow
                key={movement.id}
                movement={movement}
                last={i === data.movements.length - 1}
              />
            ))}
          </View>
          {data.movements.length ? null : (
            <EmptyState icon="documento" title={t('banco.noMovementsMonth')} />
          )}
        </>
      ) : null}
    </Screen>
  );
}
