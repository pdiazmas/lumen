import { Card, Text, space } from '@lumen/ui';
import { View } from 'react-native';

export interface Stat {
  label: string;
  value: string;
}

/** Cifras de un vistazo, de dos en dos (EMP-03): el número grande y debajo qué cuenta. */
export function StatGrid({ stats }: { stats: Stat[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {stats.map((stat) => (
        <View
          key={stat.label}
          style={{ flexBasis: '45%', flexGrow: 1 }}
          accessible
          accessibilityLabel={`${stat.label}: ${stat.value}`}
        >
          <Card>
            {/* Con la letra al máximo la cifra se encoge para caber entera en su mitad. */}
            <Text variant="titleLg" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {stat.value}
            </Text>
            <Text variant="bodySm" tone="inkMuted" maxFontSizeMultiplier={1.4}>
              {stat.label}
            </Text>
          </Card>
        </View>
      ))}
    </View>
  );
}
