import { BUDGET_WARNING_RATIO, type MonthSummary } from '@lumen/contracts';
import { Button, Chip, ListItem, SecurityAlert, Sheet, Text, space, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { euroText } from '@/shell/euroCents';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { monthsAgo, parseAmount } from './money';
import { ProgressBar } from './ProgressBar';
import { useBalance } from './useBalance';

const MONTHS_SHOWN = 6;

/** «diciembre de 2026» para un mes `AAAA-MM`. */
export function useMonthLabel() {
  const format = useFormatDate({ month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (month: string) => format(`${month}-15T12:00:00Z`);
}

function BudgetSheet({
  current,
  onDone,
  onClose,
}: {
  current: number | null;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState(current ? euroText(current) : '');
  const cents = parseAmount(amount);
  const save = useAction(async (limitCents: number | null) => {
    await bancoApi.setBudget(limitCents);
    onDone();
  });
  return (
    <Sheet visible title={t('banco.budgetTitle')} onClose={onClose}>
      <AmountField help={t('banco.budgetHelp')} value={amount} onChangeText={setAmount} />
      <StatusText message={save.error} />
      <Button
        label={t('banco.budgetSave')}
        block
        loading={save.busy}
        onPress={cents ? () => void save.run(cents) : undefined}
      />
      {current === null ? null : (
        <Button
          label={t('banco.budgetRemove')}
          variant="ghost"
          block
          onPress={() => void save.run(null)}
        />
      )}
    </Sheet>
  );
}

function Budget({ summary, onEdit }: { summary: MonthSummary; onEdit: () => void }) {
  const { t } = useTranslation();
  const { spoken } = useBalance();
  const { budgetCents, spentCents } = summary;
  if (budgetCents === null) {
    return (
      <ListItem
        icon="encuesta"
        title={t('banco.budgetAdd')}
        subtitle={t('banco.budgetAddText')}
        chevron
        last
        onPress={onEdit}
      />
    );
  }
  const ratio = spentCents / budgetCents;
  return (
    <View style={{ gap: space[2] }}>
      <ProgressBar value={ratio} label={t('banco.budgetTitle')} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text variant="bodySm" tone="inkMuted">
          {t('banco.budgetOf', { spent: spoken(spentCents), limit: spoken(budgetCents) })}
        </Text>
        <Button label={t('banco.budgetChange')} variant="ghost" small onPress={onEdit} />
      </View>
      {ratio >= BUDGET_WARNING_RATIO ? (
        <SecurityAlert
          tone="warning"
          title={t(ratio >= 1 ? 'banco.budgetOver' : 'banco.budgetNear')}
          text={t('banco.budgetWarningText')}
        />
      ) : null}
    </View>
  );
}

/**
 * Resumen del mes (m-ban-analitica, BAN-20): lo gastado y lo recibido, en qué se ha ido y el
 * presupuesto mensual, que avisa al acercarse al tope. Desde aquí se abre el extracto (BAN-35).
 */
export default function Insights() {
  const { t } = useTranslation();
  const { shown, spoken } = useBalance();
  const monthLabel = useMonthLabel();
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => monthsAgo(i));
  const [month, setMonth] = useState(months[0]!);
  const [editing, setEditing] = useState(false);
  const summary = useResource(useCallback(() => bancoApi.summary(month), [month]));
  const { failed, reload } = summary;
  // Al cambiar de mes, lo del anterior no puede verse con el nombre del nuevo.
  const data = summary.data?.month === month ? summary.data : null;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.insights')} leading={<BackButton />} />}
    >
      <HorizontalRow>
        {months.map((item) => (
          <Chip
            key={item}
            label={monthLabel(item)}
            selected={month === item}
            onPress={() => setMonth(item)}
          />
        ))}
      </HorizontalRow>
      {data ? (
        <>
          <View style={{ gap: space[1] }}>
            <Text variant="bodySm" tone="inkMuted">
              {t('banco.spent')}
            </Text>
            <Text
              variant="amountXl"
              accessibilityRole="header"
              accessibilityLabel={spoken(data.spentCents)}
            >
              {shown(data.spentCents)}
            </Text>
            <Text tone="inkMuted">
              {t('banco.received', { amount: spoken(data.receivedCents) })}
            </Text>
          </View>
          {month === months[0] ? <Budget summary={data} onEdit={() => setEditing(true)} /> : null}
          {data.byKind.length ? (
            <ListSection title={t('banco.spentOn')}>
              <View style={{ gap: space[3] }}>
                {data.byKind.map((item) => (
                  <View key={item.kind} style={{ gap: space[1] }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text>{t(`banco.kind.${item.kind}`)}</Text>
                      <Text accessibilityLabel={spoken(item.cents)}>{shown(item.cents)}</Text>
                    </View>
                    <ProgressBar
                      value={item.cents / data.spentCents}
                      label={t(`banco.kind.${item.kind}`)}
                    />
                  </View>
                ))}
              </View>
            </ListSection>
          ) : (
            <Text tone="inkMuted">{t('banco.nothingSpent')}</Text>
          )}
          <ListItem
            icon="documento"
            title={t('banco.statement')}
            subtitle={monthLabel(month)}
            chevron
            last
            onPress={() => router.push({ pathname: '/banco/extracto', params: { mes: month } })}
          />
        </>
      ) : null}
      {editing && data ? (
        <BudgetSheet
          current={data.budgetCents}
          onClose={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
