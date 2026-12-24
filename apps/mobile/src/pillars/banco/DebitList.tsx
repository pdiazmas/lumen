import type { DirectDebit } from '@lumen/contracts';
import { Badge, Button, ListItem } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { newOperationKey } from './money';

/**
 * Últimos recibos (BAN-39). Uno en plazo se puede devolver, tras confirmar: el dinero vuelve y la
 * empresa lo sabrá.
 */
export function DebitList({
  debits,
  onReturned,
}: {
  debits: DirectDebit[];
  onReturned: () => unknown;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium' });
  const [returning, setReturning] = useState<DirectDebit | null>(null);
  const giveBack = async (debit: DirectDebit) => {
    await bancoApi.returnDebit(debit.id, newOperationKey());
    setReturning(null);
    await onReturned();
  };
  const returnLabel = (debit: DirectDebit) =>
    t('banco.debits.returnTo', { name: debit.creditor, amount: euros(debit.amountCents) });
  if (!debits.length) return null;
  return (
    <ListSection title={t('banco.debits.latest')}>
      <View>
        {debits.map((debit, i) => (
          <ListItem
            key={debit.id}
            title={`${debit.creditor} · ${euros(debit.amountCents)}`}
            subtitle={date(debit.at)}
            trailing={
              debit.returnable ? (
                <Button
                  label={t('banco.debits.return')}
                  variant="ghost"
                  small
                  accessibilityLabel={returnLabel(debit)}
                  onPress={() => setReturning(debit)}
                />
              ) : debit.returned ? (
                <Badge label={t('banco.debits.returned')} tone="neutral" />
              ) : undefined
            }
            last={i === debits.length - 1}
          />
        ))}
      </View>
      {returning ? (
        <ConfirmSheet
          title={returnLabel(returning)}
          text={t('banco.debits.returnText')}
          onConfirm={() => giveBack(returning)}
          onClose={() => setReturning(null)}
        />
      ) : null}
    </ListSection>
  );
}
