import { PaymentSheet } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { useBalance } from './useBalance';

/**
 * Hoja de pago de una operación que sale de la cuenta (enviar, transferir): añade de dónde sale el
 * dinero y la comisión, y pone los mismos botones en todas. Si no hay saldo, ofrece recargar.
 */
export function AccountPaymentSheet({
  visible,
  title,
  amountCents,
  balanceCents,
  details,
  note,
  later,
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
  /** El dinero sale otro día: hoy no hace falta tener saldo. */
  later?: boolean;
  pay: {
    run: () => Promise<unknown>;
    busy: boolean;
    error: string | null;
    reset: () => void;
  };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const balance = useBalance();
  const short = !later && amountCents !== null && amountCents > balanceCents;
  const { reset } = pay;
  useEffect(() => {
    if (visible) reset();
  }, [visible, reset]);
  const topup = () => {
    onClose();
    router.push('/banco/recargar');
  };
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
      confirmLabel={t(short ? 'banco.topup' : 'banco.confirm')}
      cancelLabel={t('banco.cancel')}
      onConfirm={short ? topup : () => void pay.run()}
      onClose={onClose}
      loading={pay.busy}
      error={short ? t('banco.noFunds') : pay.error}
      note={note}
    />
  );
}
