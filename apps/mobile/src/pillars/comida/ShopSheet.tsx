import type { AdProduct } from '@lumen/contracts';
import { Button, Sheet, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { comidaApi } from './api';
import { DishSheet } from './DishSheet';

/**
 * Un plato anunciado en Social (EMP-06), con su ficha de siempre: alérgenos, nota y cantidad. Al
 * añadirlo se va directo al carrito para pagar.
 */
export default function ShopSheet({
  product,
  onClose,
}: {
  product: AdProduct;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { venueId } = product;
  const { data, failed, missing, reload } = useResource(
    useCallback(() => comidaApi.restaurant(venueId), [venueId]),
  );
  const dish = data?.sections.flatMap((section) => section.dishes).find((d) => d.id === product.id);
  if (data && dish) {
    return (
      <DishSheet
        dish={dish}
        restaurantId={venueId}
        orderable={data.open}
        onClose={onClose}
        onAdded={() => router.push('/comida/carrito')}
      />
    );
  }
  const gone = missing || (!!data && !dish);
  return (
    <Sheet visible title={product.name} onClose={onClose}>
      <Text tone="inkMuted">
        {t(gone ? 'comida.soldOut' : failed ? 'comida.loadFailed' : 'comida.loadingDish')}
      </Text>
      {failed && !gone ? (
        <Button label={t('common.retry')} variant="secondary" onPress={() => void reload()} />
      ) : null}
    </Sheet>
  );
}
