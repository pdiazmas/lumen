import { ListItem, radius, size, type ListItemProps } from '@lumen/ui';
import { AuthedImage } from '@/media/AuthedImage';
import { productThumbUrl } from './api';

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
