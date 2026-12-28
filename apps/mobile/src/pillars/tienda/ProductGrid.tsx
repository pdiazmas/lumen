import type { ProductCard, ProductQuery, ShopCategory } from '@lumen/contracts';
import { Button, EmptyState, space } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { LoadError } from '@/shell/LoadError';
import { LoadMore } from '@/shell/LoadMore';
import { useOnScreenEnd } from '@/shell/Screen';
import { tiendaApi } from './api';
import { ProductTile } from './ProductTile';
import { GridSkeleton } from './skeletons';

/** De dos en dos; el hueco del último impar se deja vacío para que no se estire. */
const pairs = (products: ProductCard[]) =>
  products.flatMap((product, i) => (i % 2 ? [] : [[product, products[i + 1]] as const]));

/** Uno que se vende mientras se baja cambia de página: sin esto saldría dos veces. */
const unique = (products: ProductCard[]) => [
  ...new Map(products.map((product) => [product.id, product])).values(),
];

/** Por dónde seguir: la página y los gustos con los que se ordenó la primera. */
const follow = (cursor: string): Pick<ProductQuery, 'page' | 'taste'> => {
  const [page, taste] = cursor.split(':') as [string, string];
  return { page: Number(page), taste: (taste ? taste.split(',') : []) as ShopCategory[] };
};

/** Productos en dos columnas, con más al llegar al final. `query` debe ser estable (useMemo). */
export function ProductGrid({
  query,
  onClear,
}: {
  query: Partial<ProductQuery>;
  /** Quita los filtros, si se pueden quitar desde aquí. */
  onClear?: () => void;
}) {
  const { t } = useTranslation();
  const paged = usePaged<ProductCard>(
    useCallback(
      async (cursor) => {
        const { products, nextPage, taste } = await tiendaApi.products({
          ...query,
          ...(cursor && follow(cursor)),
        });
        return { items: products, next: nextPage === null ? null : `${nextPage}:${taste.join()}` };
      },
      [query],
    ),
  );
  const { items, next, loaded, failed, reload, more } = paged;
  useOnScreenEnd(next ? more : null);
  if (failed) return <LoadError onRetry={reload} />;
  if (!loaded) return <GridSkeleton />;
  if (!items.length) {
    // Con un filtro más puesto, «no has guardado nada» sería mentira.
    const { saved, q, category, freeShipping, maxPriceCents } = query;
    const filtered = freeShipping || maxPriceCents;
    const none = saved && !q && !category && !filtered;
    return (
      <EmptyState
        icon={none ? 'guardar' : 'buscar'}
        title={t(none ? 'tienda.noSaved' : 'tienda.noResults')}
        text={t(
          none ? 'tienda.noSavedText' : filtered ? 'tienda.noFiltered' : 'tienda.noResultsText',
        )}
        action={
          filtered && onClear ? (
            <Button label={t('tienda.clearFilters')} variant="secondary" onPress={onClear} />
          ) : undefined
        }
      />
    );
  }
  return (
    <View style={{ gap: space[5] }}>
      {pairs(unique(items)).map(([left, right]) => (
        <View key={left.id} style={{ flexDirection: 'row', gap: space[3] }}>
          <ProductTile product={left} />
          {right ? <ProductTile product={right} /> : <View style={{ flex: 1 }} />}
        </View>
      ))}
      <LoadMore {...paged} />
    </View>
  );
}
