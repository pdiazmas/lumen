import type { AdProduct } from '@lumen/contracts';
import type { ComponentProps } from 'react';
import { AuthedImage } from '@/media/AuthedImage';
import DishShopSheet from '@/pillars/comida/ShopSheet';
import { isCompiled } from '@/pillars/registry';
import { productThumbUrl } from '@/pillars/tienda/api';
import ProductShopSheet from '@/pillars/tienda/ShopSheet';

export { useShippingText } from '@/pillars/tienda/texts';

/** La foto de lo que se anuncia, si la tiene: los platos no. */
export function ProductPhoto({
  product: { photoId },
  style,
}: {
  product: AdProduct;
  style: ComponentProps<typeof AuthedImage>['style'];
}) {
  return photoId ? <AuthedImage url={productThumbUrl(photoId)} style={style} /> : null;
}

/** Comprar un producto sin salir del reel que lo anuncia: un plato de Comida o algo de la Tienda. */
export function ProductSheet({ product, onClose }: { product: AdProduct; onClose: () => void }) {
  if (product.kind === 'plato') {
    return isCompiled('comida') ? <DishShopSheet product={product} onClose={onClose} /> : null;
  }
  return isCompiled('tienda') ? <ProductShopSheet product={product} onClose={onClose} /> : null;
}
