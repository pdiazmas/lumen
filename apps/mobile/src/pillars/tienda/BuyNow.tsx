import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkout } from './Checkout';
import { GoneText } from './Gone';

/** «Comprar»: se paga solo este producto, sin arrastrar lo que hubiera en el carrito (TIE-03). */
export default function BuyNow() {
  const { t } = useTranslation();
  const {
    opcion = '',
    visto,
    cantidad,
  } = useLocalSearchParams<{ opcion: string; visto?: string; cantidad?: string }>();
  // En la dirección: al volver de pagar con tarjeta en el navegador, sigue siendo la misma compra.
  const quantity = Number(cantidad) || 1;
  const lines = useMemo(
    () => (opcion ? [{ variantId: opcion, quantity, seenCents: Number(visto) || 0 }] : []),
    [opcion, visto, quantity],
  );
  return (
    <Checkout
      title={t('tienda.buy')}
      lines={lines}
      min={1}
      onQuantity={(_id, next) => router.setParams({ cantidad: String(next) })}
      empty={<GoneText />}
    />
  );
}
