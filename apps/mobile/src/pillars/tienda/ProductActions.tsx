import type { Product } from '@lumen/contracts';
import { IconButton } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Share } from 'react-native';
import { useShopCart } from './cartStore';

/** Lo de arriba en la ficha: compartirlo, guardarlo y el carrito. */
export function ProductActions({
  product: { id, name, saved },
  save,
}: {
  product: Product;
  save: { run: (saved: boolean) => Promise<void> };
}) {
  const { t } = useTranslation();
  const inCart = useShopCart((cart) => cart.lines.reduce((sum, line) => sum + line.quantity, 0));
  return (
    <>
      <IconButton
        icon="compartir"
        label={t('tienda.share')}
        onPress={() =>
          void Share.share({ message: `${name}\nhttps://lumen.app/tienda/producto/${id}` })
        }
      />
      <IconButton
        icon="guardar"
        active={saved}
        label={t(saved ? 'tienda.unsave' : 'tienda.save')}
        onPress={() => void save.run(!saved)}
      />
      <IconButton
        icon="carrito"
        label={t('tienda.openCart', { count: inCart })}
        dot={inCart > 0}
        onPress={() => router.push('/tienda/carrito')}
      />
    </>
  );
}
