import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkout } from './Checkout';

/** «Comprar»: se paga solo este producto, sin arrastrar lo que hubiera en el carrito (TIE-03). */
export default function BuyNow() {
  const { t } = useTranslation();
  const { opcion = '' } = useLocalSearchParams<{ opcion: string }>();
  const [quantity, setQuantity] = useState(1);
  const lines = useMemo(
    () => (opcion && quantity ? [{ variantId: opcion, quantity, seenCents: 0 }] : []),
    [opcion, quantity],
  );
  return (
    <Checkout
      title={t('tienda.buy')}
      lines={lines}
      min={1}
      onQuantity={(_id, next) => setQuantity(next)}
      empty={null}
    />
  );
}
