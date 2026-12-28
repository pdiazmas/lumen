import { SHOP_CATEGORIES, type ProductQuery, type ShopCategory } from '@lumen/contracts';
import { Button, Chip, TextField } from '@lumen/ui';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useDebounced } from '@/shell/useDebounced';
import { FiltersSheet, NO_FILTERS, type ShopFilters } from './Filters';
import { ProductGrid } from './ProductGrid';

const QUERY_MIN = 2;

/**
 * Portada de la Tienda (TIE-01): búsqueda, categorías, filtros y productos en dos columnas que no se
 * acaban al bajar. «Guardados» enseña solo los míos.
 */
export default function TiendaPillar() {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [category, setCategory] = useState<ShopCategory | null>(null);
  const [filters, setFilters] = useState<ShopFilters>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const [saved, setSaved] = useState(false);
  // Cambiar la versión vuelve a pedir la lista al tirar hacia abajo.
  const [version, setVersion] = useState(0);
  const term = useDebounced(text.trim());
  const q = term.length >= QUERY_MIN ? term : undefined;
  const query = useMemo<Partial<ProductQuery>>(
    () => ({ q, ...filters, category: category ?? undefined, ...(saved && { saved: '1' }) }),
    [q, filters, category, saved],
  );
  const title = saved
    ? t('tienda.saved')
    : q
      ? t('tienda.results')
      : t(category ? `tienda.category.${category}` : 'tienda.forYou');
  const active = [filters.freeShipping, filters.maxPriceCents].filter(Boolean).length;
  // El orden elegido también se ve: si no, «Para ti» parecería otra cosa.
  const chosen = [
    filters.sort !== NO_FILTERS.sort && t(`tienda.sort.${filters.sort}`),
    active && t('tienda.filtersOn', { count: active }),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View testID="lumen-pillar-module:tienda" style={{ flex: 1 }}>
      <Screen
        onRefresh={async () => setVersion(version + 1)}
        header={<ScreenHeader title={t('nav.tienda')} big />}
      >
        <TextField
          label={t('tienda.search')}
          search
          value={text}
          onChangeText={setText}
          autoCorrect={false}
          maxLength={40}
        />
        <HorizontalRow>
          <Chip
            label={t('tienda.saved')}
            icon="guardar"
            selected={saved}
            onPress={() => setSaved(!saved)}
          />
          <Chip
            label={t('tienda.all')}
            selected={!category && !saved}
            onPress={() => {
              setCategory(null);
              setSaved(false);
            }}
          />
          {SHOP_CATEGORIES.map((item) => (
            <Chip
              key={item}
              label={t(`tienda.category.${item}`)}
              selected={category === item}
              onPress={() => setCategory(item)}
            />
          ))}
        </HorizontalRow>
        <ListSection
          title={title}
          action={
            <Button
              label={chosen || t('tienda.filters')}
              accessibilityLabel={chosen ? `${t('tienda.filters')}: ${chosen}` : undefined}
              icon="ajustes"
              variant="ghost"
              small
              onPress={() => setFiltering(true)}
            />
          }
        >
          <ProductGrid
            key={version}
            query={query}
            onClear={() => setFilters({ ...NO_FILTERS, sort: filters.sort })}
          />
        </ListSection>
        {filtering ? (
          <FiltersSheet
            filters={filters}
            onClose={() => setFiltering(false)}
            onApply={(next) => {
              setFilters(next);
              setFiltering(false);
            }}
          />
        ) : null}
      </Screen>
    </View>
  );
}
