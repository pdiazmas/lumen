import { ListItem, radius, size, type ListItemProps } from '@lumen/ui';
import type { ShopOrderItem } from '@lumen/contracts';
import { AuthedImage } from '@/media/AuthedImage';
import { productThumbUrl } from './api';
import { useItemsTitle } from './texts';

const THUMB = { width: size.avatarLg, height: size.avatarLg, borderRadius: radius.md };

/** Fila de lista con la foto de un producto delante. */
export function ProductRow({
  photoId,
  ...row
}: Omit<ListItemProps, 'icon' | 'leading'> & { photoId: string }) {
  return (
    <ListItem {...row} leading={<AuthedImage url={productThumbUrl(photoId)} style={THUMB} />} />
  );
}

/** Fila de un pedido o de una venta: lo primero que lleva y cuántas cosas más. */
export function ItemsRow({
  items,
  ...row
}: Omit<ListItemProps, 'icon' | 'leading' | 'title' | 'fullText'> & { items: ShopOrderItem[] }) {
  const titleOf = useItemsTitle();
  return (
    // La talla va al final: cortado el nombre, dos pedidos distintos parecerían el mismo.
    <ProductRow {...row} photoId={items[0]!.photoId} title={titleOf(items)} fullText />
  );
}
