import type { Card } from '@lumen/contracts';
import { Badge, Logo, Text, radius, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Proporción de una tarjeta de pago (ISO 7810 ID-1). */
const CARD_RATIO = 85.6 / 53.98;
const DIMMED = 0.5;

/** La tarjeta dibujada (lx-card-id): logotipo, tipo, cuatro últimas cifras y titular. */
export function CardFace({ card }: { card: Card }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const off = card.status !== 'activa';
  return (
    <View
      accessible
      // En voz alta, «terminada en 3950»: los puntos de la tarjeta se leen como viñetas.
      accessibilityLabel={[
        t(`banco.cardKind.${card.kind}`),
        t('banco.cardEnding', { last: card.last4 }),
        ...(off ? [t(`banco.cardStatus.${card.status}`)] : []),
      ].join('. ')}
      style={{
        aspectRatio: CARD_RATIO,
        justifyContent: 'space-between',
        padding: space[5],
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ opacity: off ? DIMMED : 1 }}>
          <Logo height={20} />
        </View>
        <Badge label={t(off ? `banco.cardStatus.${card.status}` : `banco.cardKind.${card.kind}`)} />
      </View>
      <View style={{ gap: space[1], opacity: off ? DIMMED : 1 }}>
        <Text variant="mono">{`•••• ${card.last4}`}</Text>
        <Text variant="caption" tone="inkMuted">
          {card.holder}
        </Text>
      </View>
    </View>
  );
}
