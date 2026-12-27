import { PRODUCT_SORTS, type ProductQuery, type ProductSort } from '@lumen/contracts';
import { Button, ListItem, Sheet, Switch, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { euroCents, euroText } from '@/shell/euroCents';
import { ListSection } from '@/shell/ListSection';

/** Cómo se ordena la portada y qué se deja fuera. */
export type ShopFilters = { sort: ProductSort } & Pick<
  ProductQuery,
  'freeShipping' | 'maxPriceCents'
>;
export const NO_FILTERS: ShopFilters = { sort: 'recomendado' };

/** Orden y filtros de la Tienda (TIE-01), a la vista todos a la vez. */
export function FiltersSheet({
  filters,
  onApply,
  onClose,
}: {
  filters: ShopFilters;
  onApply: (filters: ShopFilters) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [sort, setSort] = useState(filters.sort);
  const [free, setFree] = useState(!!filters.freeShipping);
  const [price, setPrice] = useState(filters.maxPriceCents ? euroText(filters.maxPriceCents) : '');
  const maxPriceCents = euroCents(price) || undefined;
  const wrong = !!price.trim() && !maxPriceCents;
  return (
    <Sheet
      visible
      title={t('tienda.filters')}
      onClose={onClose}
      footer={
        <>
          <Button
            label={t('tienda.apply')}
            block
            onPress={
              wrong
                ? undefined
                : () => onApply({ sort, freeShipping: free ? '1' : undefined, maxPriceCents })
            }
          />
          {JSON.stringify(filters) === JSON.stringify(NO_FILTERS) ? null : (
            <Button
              label={t('tienda.clearFilters')}
              variant="ghost"
              block
              onPress={() => onApply(NO_FILTERS)}
            />
          )}
        </>
      }
    >
      <ListSection radiogroup title={t('tienda.orderBy')}>
        {PRODUCT_SORTS.map((item, i) => (
          <ListItem
            key={item}
            title={t(`tienda.sort.${item}`)}
            selected={sort === item}
            last={i === PRODUCT_SORTS.length - 1}
            onPress={() => setSort(item)}
          />
        ))}
      </ListSection>
      <TextField
        label={t('tienda.maxPrice')}
        value={price}
        onChangeText={setPrice}
        error={wrong ? t('tienda.priceExample') : undefined}
        keyboardType="decimal-pad"
        maxLength={8}
      />
      <View>
        <Switch label={t('tienda.onlyFree')} value={free} onChange={setFree} last />
      </View>
    </Sheet>
  );
}
