import { SPENDING_LIMITS } from '@lumen/contracts';
import { Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { unlessGone } from '@/api/unlessGone';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { euroText } from '@/shell/euroCents';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';
import { useBalance } from './useBalance';

const { dailyCents, monthlyCents } = SPENDING_LIMITS;

const load = async () => {
  const [{ account }, { pots }] = await Promise.all([bancoApi.status(), bancoApi.pots()]);
  return { account, pots };
};

/**
 * Sacar todo el dinero a otro banco (EST3-03): primero lo de las huchas a la cuenta y de ahí, una
 * transferencia. Vale también con la cuenta limitada, cerrada o antes de borrarla.
 */
export default function CashOut() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { shown, spoken } = useBalance();
  const { data, failed, reload } = useFocusedResource(load);
  const [closing, setClosing] = useState(false);
  const balance = data?.account?.balanceCents ?? 0;
  // Una hucha vacía no estorba para sacar el dinero: no hace falta cerrarla.
  const pots = (data?.pots ?? []).filter((pot) => pot.balanceCents);
  const closePots = async () => {
    for (const pot of pots) await unlessGone(bancoApi.closePot(pot.id));
    await reload();
    setClosing(false);
  };
  const nothing = data && !balance && !pots.length;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.cashOut.title')} leading={<BackButton />} />}
      footer={
        pots.length ? (
          <Button label={t('banco.cashOut.emptyPots')} block onPress={() => setClosing(true)} />
        ) : balance ? (
          <Button
            label={t('banco.cashOut.transfer')}
            block
            onPress={() =>
              router.push({
                pathname: '/banco/transferir',
                params: { importe: euroText(Math.min(balance, dailyCents)) },
              })
            }
          />
        ) : undefined
      }
    >
      {nothing ? (
        <EmptyState
          icon="confirmar"
          title={t('banco.cashOut.none')}
          text={t('banco.cashOut.noneText')}
        />
      ) : null}
      {data && !nothing ? (
        <>
          <Text tone="inkMuted">{t('banco.cashOut.text')}</Text>
          <ListItem
            icon="banco"
            title={t('banco.balance')}
            amount={shown(balance)}
            accessibilityLabel={`${t('banco.balance')}. ${spoken(balance)}`}
            last
          />
          {balance > dailyCents ? (
            <Text variant="bodySm" tone="inkMuted">
              {t('banco.cashOut.limits', { day: euros(dailyCents), month: euros(monthlyCents) })}
            </Text>
          ) : null}
        </>
      ) : null}
      {pots.length ? (
        <ListSection title={t('banco.pots')}>
          <View>
            {pots.map((pot, i) => (
              <ListItem
                key={pot.id}
                icon="hucha"
                title={pot.name}
                amount={shown(pot.balanceCents)}
                accessibilityLabel={`${pot.name}. ${spoken(pot.balanceCents)}`}
                last={i === pots.length - 1}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      {closing && pots.length ? (
        <ConfirmSheet
          title={t('banco.cashOut.emptyPots')}
          text={t('banco.cashOut.emptyPotsText', { count: pots.length })}
          onConfirm={closePots}
          onClose={() => setClosing(false)}
        />
      ) : null}
    </Screen>
  );
}
