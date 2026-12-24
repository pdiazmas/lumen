import { PaymentSheet } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { useBalance } from './useBalance';

/**
 * Hoja de pago de una operación que sale de la cuenta (enviar, transferir): añade de dónde sale el
 * dinero y la comisión, y pone los mismos botones en todas.
 */
export function AccountPaymentSheet({
  visible,
  title,
  amountCents,
  balanceCents,
  details,
  note,
  pay,
  onClose,
}: {
  visible: boolean;
  title: string;
  amountCents: number | null;
  balanceCents: number;
  /** A quién va y para qué; la cuenta y la comisión se añaden debajo. */
  details: { label: string; value: string }[];
  note: string;
  pay: { run: () => Promise<unknown>; busy: boolean; error: string | null };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const balance = useBalance();
  return (
    <PaymentSheet
      visible={visible}
      title={title}
      amount={amountCents ? euros(amountCents) : ''}
      details={[
        ...details,
        {
          label: t('banco.from'),
          value: `${t('banco.account')} · ${balance.spoken(balanceCents)}`,
        },
        { label: t('banco.fee'), value: euros(0) },
      ]}
      confirmLabel={t('banco.confirm')}
      cancelLabel={t('banco.cancel')}
      onConfirm={() => void pay.run()}
      onClose={onClose}
      loading={pay.busy}
      error={pay.error}
      note={note}
    />
  );
}
