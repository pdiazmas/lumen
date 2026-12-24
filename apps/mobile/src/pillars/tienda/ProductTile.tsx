import type { ProductCard } from '@lumen/contracts';
import { Badge, Text, radius, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AuthedImage } from '@/media/AuthedImage';
import { useEuros } from '@/purchases/useEuros';
import { productPhotoUrl } from './api';
import { useProductFacts } from './texts';

/** Un producto en la cuadrícula: la foto manda, y debajo precio, nombre y lo que dice la gente. */
export function ProductTile({ product }: { product: ProductCard }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { colors } = useTheme();
  const facts = useProductFacts()(product);
  const price = euros(product.priceCents);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[product.name, price, product.soldOut && t('tienda.soldOut'), facts]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push({ pathname: '/tienda/producto/[id]', params: { id: product.id } })}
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
        <AuthedImage url={productPhotoUrl(product.photoId)} style={{ flex: 1 }} />
        {product.soldOut ? (
          <View style={{ position: 'absolute', left: space[2], top: space[2] }}>
            <Badge label={t('tienda.soldOut')} />
          </View>
        ) : null}
      </View>
      <View>
        <Text variant="titleSm">{price}</Text>
        <Text variant="bodySm" numberOfLines={2}>
          {product.name}
        </Text>
        {facts ? (
          <Text variant="caption" tone="inkMuted" numberOfLines={1}>
            {facts}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
