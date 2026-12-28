import { SHIFT_HOURS_MAX, type WorkContract } from '@lumen/contracts';
import { Button, Sheet, StatusText, Text, announce, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { QuantityStepper } from '@/shell/QuantityStepper';
import { trabajoApi } from './api';
import { paidHours } from './contractState';

/**
 * Las horas de verdad de un turno ya empezado, si no fueron las firmadas (TRA-27). Una parte propone y
 * la otra acepta o lo deja como estaba; hasta entonces no se paga.
 */
export function AgreedHours({
  contract,
  party,
  onChanged,
}: {
  contract: WorkContract;
  party: string;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { askedHours: asked } = contract;
  const current = paidHours(contract);
  const [choosing, setChoosing] = useState(false);
  const [hours, setHours] = useState(current);
  const say = useAction(
    async (count: number, said: 'hoursAsked' | 'hoursAgreed' | 'hoursKept') => {
      // Si la otra parte lo ha cambiado mientras tanto, la lista nueva lo enseña.
      await trabajoApi.agreeHours(contract.id, count).finally(onChanged);
      announce(t(`trabajo.said.${said}`));
      setChoosing(false);
    },
    { CONFLICT: 'trabajo.hours.changed' },
  );
  const amount = (count: number) => euros(count * contract.payCents);
  if (asked) {
    const mine = asked.by === contract.side;
    const { hours: count } = asked;
    return (
      <View style={{ gap: space[2] }}>
        <Text variant="bodySm">
          {t(mine ? 'trabajo.hours.waiting' : 'trabajo.hours.asked', {
            name: party,
            count,
            amount: amount(count),
          })}
        </Text>
        <StatusText message={say.error} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {mine ? null : (
            <Button
              label={t('trabajo.hours.accept', { count })}
              variant="solid"
              small
              loading={say.busy}
              onPress={() => void say.run(count, 'hoursAgreed')}
            />
          )}
          <Button
            label={t(mine ? 'trabajo.hours.withdraw' : 'trabajo.hours.keep', { count: current })}
            variant="ghost"
            small
            disabled={say.busy}
            onPress={() => void say.run(current, 'hoursKept')}
          />
        </View>
      </View>
    );
  }
  return (
    <>
      <Button
        label={t('trabajo.hours.change')}
        variant="ghost"
        small
        flush
        onPress={() => {
          setHours(current);
          say.reset();
          setChoosing(true);
        }}
      />
      {choosing ? (
        <Sheet
          visible
          title={t('trabajo.hours.change')}
          onClose={() => setChoosing(false)}
          busy={say.busy}
        >
          <Text>{t('trabajo.hours.text', { name: party, count: current })}</Text>
          <View style={{ alignItems: 'center', gap: space[2] }}>
            <QuantityStepper
              name={t('trabajo.deal.hours')}
              value={hours}
              min={1}
              max={SHIFT_HOURS_MAX}
              onChange={setHours}
            />
            <Text variant="bodySm" tone="inkMuted">
              {t('trabajo.deal.shiftTotal', { count: hours, amount: amount(hours) })}
            </Text>
          </View>
          <StatusText message={say.error} />
          <Button
            label={t('trabajo.hours.propose', { count: hours })}
            variant="primary"
            block
            disabled={hours === current}
            loading={say.busy}
            onPress={() => void say.run(hours, 'hoursAsked')}
          />
        </Sheet>
      ) : null}
    </>
  );
}
