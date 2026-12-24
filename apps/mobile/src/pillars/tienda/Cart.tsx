import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { setQuantity, useShopCart } from './cartStore';
import { Checkout } from './Checkout';

/** El carrito de la Tienda (TIE-03): varias tiendas en una sola compra. */
export default function Cart() {
  const { t } = useTranslation();
  const lines = useShopCart((cart) => cart.lines);
  return (
    <Checkout
      title={t('tienda.cart')}
      lines={lines}
      onQuantity={setQuantity}
      empty={
        <EmptyState
          icon="carrito"
          title={t('tienda.emptyCart')}
          text={t('tienda.emptyCartText')}
          action={
            <Button
              label={t('tienda.seeProducts')}
              variant="secondary"
              onPress={() => router.dismissTo('/tienda')}
            />
          }
        />
      }
    />
  );
}
