import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { useMoneyAction } from './useMoneyAction';

/** La portada de Banco con flecha para volver a donde se estaba. */
export const ACCOUNT_AND_BACK = { pathname: '/banco', params: { volver: '1' } } as const;
const TOPUP_AND_BACK = { pathname: '/banco/recargar', params: { volver: 'compra' } } as const;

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
  { label, onPay, onClose }: { label: string; onPay: () => void; onClose: () => void },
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
        ? { confirmLabel: t('banco.topup'), onConfirm: go(TOPUP_AND_BACK) }
        : { confirmLabel: label, onConfirm: onPay };
  return {
    ...fix,
    onClose,
    loading: busy,
    error,
  };
}
