import type { Movement, PublicProfile } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';

export const personName = (p: PublicProfile) => p.displayName ?? `@${p.username}`;

/** Título e importe con signo de un movimiento, en el idioma de la app. */
export function useMovementText() {
  const { t } = useTranslation();
  const euros = useEuros();
  return (m: Movement) => {
    const incoming = m.amountCents > 0;
    const name = m.counterparty ? personName(m.counterparty) : t('banco.someone');
    const titles = {
      recarga: m.source ? t(`banco.topupFrom.${m.source}`) : t('banco.kind.recarga'),
      pago: t(incoming ? 'banco.receivedFrom' : 'banco.sentTo', { name }),
      hucha: t(incoming ? 'banco.potOut' : 'banco.potIn', { name: m.concept }),
      tarjeta: m.concept,
      compra: m.concept,
      reembolso: t('banco.refundFrom', { name: m.concept }),
      liquidacion: t('banco.payoutFrom', { name: m.concept }),
      nomina: t(incoming ? 'banco.payrollFrom' : 'banco.payrollTo', { name }),
      cashback: t('banco.kind.cashback'),
      recibo: t('banco.debits.billFrom', { name: m.concept }),
      // Entre cuentas de LUMEN quien la recibe ve a la persona; quien la envía, al beneficiario.
      transferencia: incoming
        ? t('banco.receivedFrom', { name })
        : t('banco.transferTo', { name: m.concept }),
    };
    return {
      /** Mover dinero a una hucha propia o sacarlo no es un ingreso: no va en verde. */
      incoming: incoming && m.kind !== 'hucha',
      title: titles[m.kind],
      /** Lo que escribió quien pagó. En los demás el concepto ya va en el título. */
      note:
        m.kind === 'pago' || m.kind === 'nomina' || (m.kind === 'transferencia' && incoming)
          ? m.concept
          : '',
      amount: `${incoming ? '+' : '−'}${euros(Math.abs(m.amountCents))}`,
    };
  };
}
