import type { AdProduct } from '@lumen/contracts';
import DishShopSheet from '@/pillars/comida/ShopSheet';
import { isCompiled } from '@/pillars/registry';
import ProductShopSheet from '@/pillars/tienda/ShopSheet';

/** Comprar un producto sin salir del reel que lo anuncia: un plato de Comida o algo de la Tienda. */
export function ProductSheet({
  product,
  adId,
  onClose,
}: {
  product: AdProduct;
  adId: string;
  onClose: () => void;
}) {
  if (product.kind === 'plato') {
    return isCompiled('comida') ? <DishShopSheet product={product} onClose={onClose} /> : null;
  }
  return isCompiled('tienda') ? (
    <ProductShopSheet product={product} adId={adId} onClose={onClose} />
  ) : null;
}
