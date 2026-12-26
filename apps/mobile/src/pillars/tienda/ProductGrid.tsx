import type { ProductCard, ProductQuery } from '@lumen/contracts';
import { EmptyState, space } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { LoadError } from '@/shell/LoadError';
import { LoadMore } from '@/shell/LoadMore';
import { Loading } from '@/shell/Loading';
import { useOnScreenEnd } from '@/shell/Screen';
import { tiendaApi } from './api';
import { ProductTile } from './ProductTile';

/** De dos en dos; el hueco del último impar se deja vacío para que no se estire. */
const pairs = (products: ProductCard[]) =>
  products.flatMap((product, i) => (i % 2 ? [] : [[product, products[i + 1]] as const]));

/** Productos en dos columnas, con más al llegar al final. `query` debe ser estable (useMemo). */
export function ProductGrid({ query }: { query: Partial<ProductQuery> }) {
  const { t } = useTranslation();
  const paged = usePaged<ProductCard>(
    useCallback(
      async (cursor) => {
        const { products, nextPage } = await tiendaApi.products({
          ...query,
          page: cursor ? Number(cursor) : undefined,
        });
        return { items: products, next: nextPage === null ? null : String(nextPage) };
      },
      [query],
    ),
  );
  const { items, next, loaded, failed, reload, more } = paged;
  useOnScreenEnd(next ? more : null);
  if (failed) return <LoadError onRetry={reload} />;
  if (!loaded) return <Loading />;
  if (!items.length) {
    return (
      <EmptyState
        icon={query.saved ? 'guardar' : 'buscar'}
        title={t(query.saved ? 'tienda.noSaved' : 'tienda.noResults')}
        text={t(query.saved ? 'tienda.noSavedText' : 'tienda.noResultsText')}
      />
    );
  }
  return (
    <View style={{ gap: space[5] }}>
      {pairs(items).map(([left, right]) => (
        <View key={left.id} style={{ flexDirection: 'row', gap: space[3] }}>
          <ProductTile product={left} />
          {right ? <ProductTile product={right} /> : <View style={{ flex: 1 }} />}
        </View>
      ))}
      <LoadMore {...paged} />
    </View>
  );
}
