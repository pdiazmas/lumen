import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { useMoneyAction } from './useMoneyAction';

/**
 * El botón y el estado de la hoja de pago de una compra. Si falta la cuenta de Banco, el mismo botón
 * lleva a abrirla (R9B-12).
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
  const openAccount = () => {
    onClose();
    router.push('/banco');
  };
  const needsAccount = errorCode === 'NOT_FOUND';
  return {
    confirmLabel: needsAccount ? t('purchase.openAccount') : label,
    onConfirm: needsAccount ? openAccount : onPay,
    onClose,
    loading: busy,
    error,
  };
}
