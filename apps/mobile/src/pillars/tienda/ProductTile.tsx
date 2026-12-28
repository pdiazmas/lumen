import type { ProductCard } from '@lumen/contracts';
import { Badge, Text, radius, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AuthedImage } from '@/media/AuthedImage';
import { useEuros } from '@/purchases/useEuros';
import { productThumbUrl } from './api';
import { openProduct, useProductFacts, useShippingText } from './texts';

/** Un producto en la cuadrícula: la foto manda, y debajo precio, nombre y lo que dice la gente. */
export function ProductTile({ product }: { product: ProductCard }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { colors } = useTheme();
  const facts = useProductFacts()(product);
  const price = euros(product.priceCents);
  const shipping = useShippingText()(product.shippingCents);
  const unavailable = product.soldOut && t(product.paused ? 'tienda.onHoliday' : 'tienda.soldOut');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[product.name, price, unavailable, shipping, facts.spoken]
        .filter(Boolean)
        .join(', ')}
      onPress={() => openProduct(product.id)}
      style={({ pressed }) => ({ flex: 1, gap: space[2], opacity: pressed ? 0.7 : 1 })}
    >
      <View
        style={{
          aspectRatio: 4 / 5,
          borderRadius: radius.lg,
          overflow: 'hidden',
          backgroundColor: colors.surface1,
        }}
      >
        <AuthedImage url={productThumbUrl(product.photoId)} style={{ flex: 1 }} />
        {unavailable ? (
          <View style={{ position: 'absolute', left: space[2], top: space[2] }}>
            <Badge label={unavailable} />
          </View>
        ) : null}
      </View>
      <View>
        <Text variant="titleSm">{price}</Text>
        <Text variant="bodySm" numberOfLines={2}>
          {product.name}
        </Text>
        <Text variant="caption" tone="inkMuted" numberOfLines={1}>
          {shipping}
        </Text>
        {facts.seen ? (
          <Text variant="caption" tone="inkMuted" numberOfLines={2}>
            {facts.seen}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
