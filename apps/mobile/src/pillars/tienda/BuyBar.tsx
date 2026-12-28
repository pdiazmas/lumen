import type { Product, ProductVariant } from '@lumen/contracts';
import { Button, Sheet, StatusText, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { haptic } from '@/shell/haptics';
import { addToCart } from './cartStore';
import { ProductRow } from './ProductRow';
import { buyNow } from './texts';
import type { useChosenVariant } from './useChosenVariant';

type Purchase = 'add' | 'buy';

/** El pie: añadir o comprar, con la opción pedida en una hoja si aún no se ha elegido. */
export function BuyBar({
  product,
  choice,
}: {
  product: Product;
  choice: ReturnType<typeof useChosenVariant>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { variant, picker, canAdd } = choice;
  const [choosing, setChoosing] = useState<Purchase | null>(null);
  const [added, setAdded] = useState(false);
  const go = (what: Purchase, option: ProductVariant) => {
    setChoosing(null);
    if (what === 'buy') {
      buyNow(option.id, product.priceCents);
      return;
    }
    addToCart(option, product.priceCents);
    setAdded(true);
    haptic.success();
  };
  const press = (what: Purchase) => (variant ? go(what, variant) : setChoosing(what));
  const full = !!variant && !canAdd;
  if (product.shop.mine) {
    return (
      <Button
        label={t('tienda.sell.editProduct')}
        variant="secondary"
        block
        onPress={() => router.push({ pathname: '/tienda/editar/[id]', params: { id: product.id } })}
      />
    );
  }
  if (product.soldOut) {
    return <Button label={t(product.paused ? 'tienda.onHoliday' : 'tienda.soldOut')} block />;
  }
  return (
    <View style={{ gap: space[2] }}>
      {added || full ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <StatusText
            tone="ink"
            message={t(full ? 'tienda.allInCart' : 'tienda.added')}
            style={{ flex: 1 }}
          />
          <Button
            label={t('tienda.seeCart')}
            variant="ghost"
            small
            onPress={() => router.push('/tienda/carrito')}
          />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <View style={{ flex: 1 }}>
          <Button
            label={t('tienda.add')}
            variant="secondary"
            block
            onPress={full ? undefined : () => press('add')}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t('tienda.buy')} block onPress={() => press('buy')} />
        </View>
      </View>
      {choosing ? (
        <Sheet
          visible
          title={t('tienda.chooseOption')}
          onClose={() => setChoosing(null)}
          footer={
            <Button
              label={t(choosing === 'buy' ? 'tienda.buy' : 'tienda.add')}
              block
              onPress={
                variant && (choosing === 'buy' || canAdd) ? () => go(choosing, variant) : undefined
              }
            />
          }
        >
          <ProductRow
            photoId={product.photoId}
            title={product.name}
            subtitle={euros(product.priceCents)}
            last
          />
          {picker}
        </Sheet>
      ) : null}
    </View>
  );
}
