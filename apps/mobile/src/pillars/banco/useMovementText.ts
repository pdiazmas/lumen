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
    const person = t(incoming ? 'banco.receivedFrom' : 'banco.sentTo', { name });
    return {
      incoming,
      title: m.kind === 'recarga' && m.source ? t(`banco.topupFrom.${m.source}`) : person,
      amount: `${incoming ? '+' : '−'}${euros(Math.abs(m.amountCents))}`,
    };
  };
}
