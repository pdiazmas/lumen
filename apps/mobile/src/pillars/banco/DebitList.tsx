import { DEBIT_RETURN_DAYS, type DirectDebit } from '@lumen/contracts';
import { Badge, Button, ListItem, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';
import { ReturnDebitSheet, useReturnLabel } from './ReturnDebitSheet';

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
  const returnLabel = useReturnLabel();
  if (!debits.length) return null;
  return (
    <ListSection title={t('banco.debits.latest')}>
      <View>
        {debits.map((debit, i) => (
          <ListItem
            key={debit.id}
            title={debit.creditor}
            amount={euros(debit.amountCents)}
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
      <Text variant="bodySm" tone="inkMuted">
        {t('banco.debits.returnTerm', { weeks: DEBIT_RETURN_DAYS / 7 })}
      </Text>
      {returning ? (
        <ReturnDebitSheet
          debit={returning}
          onReturned={onReturned}
          onClose={() => setReturning(null)}
        />
      ) : null}
    </ListSection>
  );
}
