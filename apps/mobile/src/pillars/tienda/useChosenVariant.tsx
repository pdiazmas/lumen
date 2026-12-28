import type { Product } from '@lumen/contracts';
import { Chip, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { SectionTitle } from '@/shell/ListSection';
import { cartIsFull, useShopCart } from './cartStore';

/** Con esto o menos se avisa de cuántas quedan. Es el dato real, nunca un reclamo. */
const FEW = 5;

/**
 * Elegir talla, color o modelo: el selector, la elegida y si se puede añadir. Lo agotado se ve y no
 * se elige. Un producto sin opciones no pregunta nada;
 * si solo le queda una, se ve cuál es.
 */
export function useChosenVariant(product: Product | null) {
  const { t } = useTranslation();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const lines = useShopCart((cart) => cart.lines);
  const options = product?.variants ?? [];
  const variant = options.find(
    (option) => option.stock > 0 && (option.id === chosenId || options.length === 1),
  );
  const picker = (
    <>
      {options.length > 1 || options[0]?.name ? (
        <View style={{ gap: space[2] }} accessibilityLabel={t('tienda.options')}>
          <SectionTitle>{t('tienda.options')}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {options.map(({ id, name, stock }) => (
              <Chip
                key={id}
                label={stock ? name : `${name} · ${t('tienda.soldOut')}`}
                selected={variant?.id === id}
                disabled={!stock}
                onPress={() => setChosenId(id)}
              />
            ))}
          </View>
        </View>
      ) : null}
      {variant && variant.stock <= FEW ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('tienda.left', { count: variant.stock })}
        </Text>
      ) : null}
    </>
  );
  const inCart = lines.find((line) => line.variantId === variant?.id)?.quantity ?? 0;
  return {
    variant,
    picker,
    /** Cabe otra unidad de la elegida en el carrito. */
    canAdd: !!variant && !cartIsFull(lines, variant.id) && inCart < variant.stock,
  };
}
