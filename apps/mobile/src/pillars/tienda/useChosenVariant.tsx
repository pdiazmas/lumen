import type { Product } from '@lumen/contracts';
import { Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Choice } from '@/shell/Choice';
import { cartIsFull, useShopCart } from './cartStore';

/** Con esto o menos se avisa de cuántas quedan. Es el dato real, nunca un reclamo. */
const FEW = 5;

/**
 * Elegir talla, color o modelo: el selector, la elegida y si se puede añadir. Un producto sin
 * opciones no pregunta nada.
 */
export function useChosenVariant(product: Product | null) {
  const { t } = useTranslation();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const lines = useShopCart((cart) => cart.lines);
  const options = product?.variants ?? [];
  const available = options.filter((option) => option.stock > 0);
  const variant =
    available.find((option) => option.id === chosenId) ??
    (options.length === 1 ? available[0] : undefined);
  const byId = new Map(options.map((option) => [option.id, option]));
  const picker = (
    <>
      {options.length > 1 ? (
        <Choice
          title={t('tienda.options')}
          options={available.map((option) => option.id)}
          value={variant?.id ?? null}
          label={(id) => byId.get(id)!.name}
          onChange={setChosenId}
        />
      ) : null}
      {variant && variant.stock <= FEW ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('tienda.left', { count: variant.stock })}
        </Text>
      ) : null}
    </>
  );
  const canAdd = !!variant && !product?.shop.mine && !cartIsFull(lines, variant.id);
  return { variant, picker, canAdd };
}
