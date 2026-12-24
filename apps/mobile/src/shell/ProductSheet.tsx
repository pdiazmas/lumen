import type { AdProduct } from '@lumen/contracts';
import ShopSheet from '@/pillars/comida/ShopSheet';
import { isCompiled } from '@/pillars/registry';

/** Comprar un producto sin salir de donde se anuncia. Hoy todo lo que se vende es de Comida. */
export function ProductSheet({ product, onClose }: { product: AdProduct; onClose: () => void }) {
  return product.kind === 'plato' && isCompiled('comida') ? (
    <ShopSheet product={product} onClose={onClose} />
  ) : null;
}
