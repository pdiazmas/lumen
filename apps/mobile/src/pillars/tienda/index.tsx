import {
  PRODUCT_SORTS,
  SHOP_CATEGORIES,
  type ProductQuery,
  type ProductSort,
  type ShopCategory,
} from '@lumen/contracts';
import { Button, Chip, TextField } from '@lumen/ui';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { ProductGrid } from './ProductGrid';

const QUERY_MIN = 2;

/**
 * Portada de la Tienda (TIE-01): búsqueda, categorías y productos en dos columnas que no se acaban
 * al bajar. «Guardados» enseña solo los míos.
 */
export default function TiendaPillar() {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [category, setCategory] = useState<ShopCategory | null>(null);
  const [sort, setSort] = useState<ProductSort>('recomendado');
  const [saved, setSaved] = useState(false);
  // Cambiar la versión vuelve a pedir la lista al tirar hacia abajo.
  const [version, setVersion] = useState(0);
  const term = text.trim();
  const q = term.length >= QUERY_MIN ? term : undefined;
  const query = useMemo<Partial<ProductQuery>>(
    () => ({ q, sort, category: category ?? undefined, ...(saved && { saved: '1' }) }),
    [q, sort, category, saved],
  );
  const nextSort = PRODUCT_SORTS[(PRODUCT_SORTS.indexOf(sort) + 1) % PRODUCT_SORTS.length]!;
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
          <Chip label={t('tienda.all')} selected={!category} onPress={() => setCategory(null)} />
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
          title={t(saved ? 'tienda.saved' : q ? 'tienda.results' : 'tienda.forYou')}
          action={
            <Button
              label={t('tienda.sortBy', { by: t(`tienda.sort.${sort}`) })}
              variant="ghost"
              small
              onPress={() => setSort(nextSort)}
            />
          }
        >
          <ProductGrid key={version} query={query} />
        </ListSection>
      </Screen>
    </View>
  );
}
