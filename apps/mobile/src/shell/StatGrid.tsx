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
            <Text variant="titleLg">{stat.value}</Text>
            <Text variant="bodySm" tone="inkMuted">
              {stat.label}
            </Text>
          </Card>
        </View>
      ))}
    </View>
  );
}
