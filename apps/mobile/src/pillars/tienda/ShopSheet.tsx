import type { AdProduct } from '@lumen/contracts';
import { Button, Sheet, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { tiendaApi } from './api';
import { ProductRow } from './ProductRow';
import { openProduct, useProductFacts, useShippingText } from './texts';
import { useChosenVariant } from './useChosenVariant';

/**
 * Un producto anunciado en Reels (EMP-06), para comprarlo sin salir del vídeo: opciones, envío y a
 * pagar solo eso. Que la venta viene del anuncio lo apunta el servidor cuando se abre esta hoja.
 */
export default function TiendaShopSheet({
  product: { id, name },
  onClose,
}: {
  product: AdProduct;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const facts = useProductFacts();
  const shipping = useShippingText();
  const { data, failed, missing, reload } = useResource(
    useCallback(() => tiendaApi.product(id), [id]),
  );
  const { variant, picker } = useChosenVariant(data);
  const leave = (go: () => void) => {
    onClose();
    go();
  };
  const blocked = data?.shop.mine
    ? 'tienda.isMine'
    : data?.soldOut
      ? 'tienda.soldOut'
      : variant
        ? null
        : 'tienda.chooseOption';
  return (
    <Sheet visible title={name} onClose={onClose}>
      {data ? (
        <>
          <ProductRow
            photoId={data.photoId}
            title={euros(data.priceCents)}
            subtitle={[facts(data).seen, shipping(data.shop.shippingCents)]
              .filter(Boolean)
              .join(' · ')}
            last
          />
          {picker}
          <Button
            label={t(blocked ?? 'tienda.buy')}
            block
            onPress={
              blocked
                ? undefined
                : () =>
                    leave(() =>
                      router.push({ pathname: '/tienda/comprar', params: { opcion: variant!.id } }),
                    )
            }
          />
          <Button
            label={t('tienda.seeProduct')}
            variant="ghost"
            block
            onPress={() => leave(() => openProduct(id))}
          />
        </>
      ) : (
        <Text tone="inkMuted">
          {t(missing ? 'tienda.gone' : failed ? 'errors.offline' : 'tienda.loading')}
        </Text>
      )}
      {failed && !missing && !data ? (
        <Button label={t('common.retry')} variant="secondary" onPress={() => void reload()} />
      ) : null}
    </Sheet>
  );
}
