import { Icon, Text, radius, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

const DOT = 28;
const LINE = 4;

/**
 * Por dónde va el reparto (COM-34): un trazado del restaurante a casa con el punto del repartidor.
 * Solo existe mientras el pedido está en camino; no enseña calles ni guarda el recorrido.
 */
export function CourierTrack({ progress, minutesLeft }: { progress: number; minutesLeft: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const percent = Math.round(progress * 100);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('comida.courier.label', { count: minutesLeft })}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ gap: space[2] }}
    >
      <View style={{ height: DOT, justifyContent: 'center', marginHorizontal: DOT / 2 }}>
        <View
          style={{ height: LINE, borderRadius: radius.full, backgroundColor: colors.surface2 }}
        />
        <View
          style={{
            position: 'absolute',
            left: 0,
            width: `${percent}%`,
            height: LINE,
            borderRadius: radius.full,
            backgroundColor: colors.ink,
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: `${percent}%`,
            marginLeft: -DOT / 2,
            width: DOT,
            height: DOT,
            borderRadius: radius.full,
            backgroundColor: colors.ink,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="enviar" size={16} color={colors.inkInverse} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text variant="caption" tone="inkMuted">
          {t('comida.courier.from')}
        </Text>
        <Text variant="caption">{t('comida.courier.left', { count: minutesLeft })}</Text>
        <Text variant="caption" tone="inkMuted">
          {t('comida.courier.to')}
        </Text>
      </View>
    </View>
  );
}
