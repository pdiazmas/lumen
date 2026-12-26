import { announce } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { newOperationKey } from '@/purchases/useMoneyAction';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { bancoApi } from './api';

/** Lo que hace falta para devolver un recibo, venga de la lista o de su movimiento. */
export interface ReturnableDebit {
  id: string;
  creditor: string;
  amountCents: number;
}

/** «Devolver 32,50 € de Aguas de Lleida». */
export function useReturnLabel() {
  const { t } = useTranslation();
  const euros = useEuros();
  return ({ creditor, amountCents }: ReturnableDebit) =>
    t('banco.debits.returnTo', { name: creditor, amount: euros(amountCents) });
}

/** Devolver un recibo en plazo (BAN-39): el dinero vuelve y la empresa lo sabrá. */
export function ReturnDebitSheet({
  debit,
  onReturned,
  onClose,
}: {
  debit: ReturnableDebit;
  onReturned: () => unknown;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const label = useReturnLabel();
  return (
    <ConfirmSheet
      title={label(debit)}
      text={t('banco.debits.returnText')}
      confirmLabel={t('banco.debits.return')}
      messages={{ CONFLICT: 'banco.debits.tooLate' }}
      onConfirm={async () => {
        // Un recibo se devuelve una sola vez, sea cual sea la clave: repetirlo da la misma devolución.
        await bancoApi.returnDebit(debit.id, newOperationKey());
        announce(t('banco.said.debitReturned'));
        onClose();
        await onReturned();
      }}
      onClose={onClose}
    />
  );
}
