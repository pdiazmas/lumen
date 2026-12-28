import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { useMoneyAction } from './useMoneyAction';

/** La portada de Banco con flecha para volver a donde se estaba. */
export const ACCOUNT_AND_BACK = { pathname: '/banco', params: { volver: '1' } } as const;
const EUR = 100;
/** A recargar y volver, con lo que falta ya puesto si se sabe. */
const topupAndBack = (missingCents = 0) => ({
  pathname: '/banco/recargar' as const,
  params: {
    volver: 'compra',
    ...(missingCents > 0 && { importe: String(Math.ceil(missingCents / EUR)) }),
  },
});

/**
 * El botón y el estado de la hoja de pago de una compra. Si falta la cuenta de Banco o no llega el
 * saldo, el mismo botón lleva a arreglarlo, con flecha para volver a la compra (R9B-12, R6B-04).
 */
export function usePayButton(
  {
    busy,
    error,
    errorCode,
  }: Pick<ReturnType<typeof useMoneyAction>, 'busy' | 'error' | 'errorCode'>,
  {
    label,
    missingCents,
    onPay,
    onClose,
  }: { label: string; missingCents?: number; onPay: () => void; onClose: () => void },
) {
  const { t } = useTranslation();
  const go = (href: Href) => () => {
    onClose();
    router.push(href);
  };
  const fix =
    errorCode === 'NOT_FOUND'
      ? { confirmLabel: t('purchase.openAccount'), onConfirm: go(ACCOUNT_AND_BACK) }
      : errorCode === 'INSUFFICIENT_FUNDS'
        ? { confirmLabel: t('banco.topup'), onConfirm: go(topupAndBack(missingCents)) }
        : { confirmLabel: label, onConfirm: onPay };
  return {
    ...fix,
    onClose,
    loading: busy,
    error,
  };
}
