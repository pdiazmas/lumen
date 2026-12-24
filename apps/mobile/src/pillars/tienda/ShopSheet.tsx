import type { AdProduct } from '@lumen/contracts';
import { Button, Sheet, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { tiendaApi } from './api';
import { addToCart } from './cartStore';
import { ProductRow } from './ProductRow';
import { useProductFacts, useShippingText } from './texts';
import { useChosenVariant } from './useChosenVariant';

/**
 * Un producto anunciado en Reels (EMP-06), para comprarlo sin salir del vídeo: opciones, envío y al
 * carrito. La línea recuerda el anuncio, que es de donde sale la comisión.
 */
export default function TiendaShopSheet({
  product: { id, name },
  adId,
  onClose,
}: {
  product: AdProduct;
  adId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const facts = useProductFacts();
  const shipping = useShippingText();
  const { data, failed, missing, reload } = useResource(
    useCallback(() => tiendaApi.product(id), [id]),
  );
  const { variant, picker, canAdd } = useChosenVariant(data);
  const leave = (go: () => void) => {
    onClose();
    go();
  };
  return (
    <Sheet visible title={name} onClose={onClose}>
      {data ? (
        <>
          <ProductRow
            photoId={data.photoId}
            title={euros(data.priceCents)}
            subtitle={[facts(data), shipping(data.shop.shippingCents)].filter(Boolean).join(' · ')}
            last
          />
          {picker}
          <Button
            label={t(
              data.soldOut ? 'tienda.soldOut' : variant ? 'tienda.buy' : 'tienda.chooseOption',
            )}
            block
            onPress={
              canAdd
                ? () =>
                    leave(() => {
                      addToCart(variant!.id, adId);
                      router.push('/tienda/carrito');
                    })
                : undefined
            }
          />
          <Button
            label={t('tienda.seeProduct')}
            variant="ghost"
            block
            onPress={() =>
              leave(() => router.push({ pathname: '/tienda/producto/[id]', params: { id } }))
            }
          />
        </>
      ) : (
        <Text tone="inkMuted">
          {t(missing ? 'tienda.soldOut' : failed ? 'errors.offline' : 'tienda.loading')}
        </Text>
      )}
      {failed && !missing && !data ? (
        <Button label={t('common.retry')} variant="secondary" onPress={() => void reload()} />
      ) : null}
    </Sheet>
  );
}
