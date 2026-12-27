import type { WorkContract } from '@lumen/contracts';
import { Card, KeyValue } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { useDayLabel } from '@/shell/calendarDay';
import { isUpcoming, shiftOf, stateOf } from './contractState';
import { useShiftHours } from './texts';

/** De un vistazo, lo que quien vive de turnos mira cada día: el próximo y cuánto le deben. */
export function ShiftSummary({ contracts }: { contracts: WorkContract[] }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const dayLabel = useDayLabel();
  const shiftHours = useShiftHours();
  // El servidor los manda por fecha: el primero por venir es el próximo.
  const next = contracts.find((contract) => contract.totalCents !== null && isUpcoming(contract));
  const unpaid = contracts.filter((contract) => stateOf(contract) === 'awaiting');
  if (!next && !unpaid.length) return null;
  const shift = next && shiftOf(next);
  return (
    <Card>
      {next ? (
        <KeyValue
          label={t('trabajo.deal.next')}
          value={[dayLabel(next.startsOn), shift ? shiftHours(shift) : next.companyName].join(
            ' · ',
          )}
          last={!unpaid.length}
        />
      ) : null}
      {unpaid.length ? (
        <KeyValue
          label={t('trabajo.deal.state.awaiting')}
          value={t('trabajo.deal.awaitingTotal', {
            count: unpaid.length,
            amount: euros(unpaid.reduce((sum, contract) => sum + contract.totalCents!, 0)),
          })}
          last
        />
      ) : null}
    </Card>
  );
}
