import { PaymentSheet } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { buy } from './store';
import { useEuros } from './useEuros';

/**
 * Confirmar una suscripción (m-nuc-plus-pago) con la hoja de pago, la única vía para pagar
 * (regla 3). La compra es simulada: se dice siempre en la hoja. Precio final con IVA y
 * desistimiento a la vista antes de confirmar (CUM-09).
 */
export function PurchaseSheet({
  title,
  plan,
  productId,
  todayCents,
  monthlyCents,
  renewal,
  isStillWanted,
  onBought,
  onClose,
}: {
  title: string;
  plan: string;
  productId: string;
  todayCents: number;
  monthlyCents: number;
  /** Desde cuándo se cobra el precio mensual, ya formateado. */
  renewal: string;
  /** Se mira justo antes de cobrar: puede haberse comprado en otro móvil. */
  isStillWanted?: () => Promise<boolean>;
  onBought: (purchase: Awaited<ReturnType<typeof buy>>) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const confirm = useAction(async () => {
    if ((await isStillWanted?.()) ?? true) await onBought(await buy(productId));
    onClose();
  });
  return (
    <PaymentSheet
      visible
      title={title}
      amount={euros(todayCents)}
      details={[
        { label: t('purchase.plan'), value: plan },
        { label: t('purchase.today'), value: euros(todayCents) },
        {
          label: t('purchase.from', { date: renewal }),
          value: t('purchase.perMonth', { price: euros(monthlyCents) }),
        },
        { label: t('purchase.method'), value: t('purchase.simulated') },
      ]}
      confirmLabel={t('purchase.confirm')}
      error={confirm.error}
      note={t('purchase.consumerNote')}
      cancelLabel={t('common.cancel')}
      loading={confirm.busy}
      onConfirm={() => void confirm.run()}
      onClose={onClose}
    />
  );
}
