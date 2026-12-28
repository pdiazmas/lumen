import { radius, size, space, useTheme } from '@lumen/ui';
import { View, type ViewStyle } from 'react-native';

/** Un hueco gris con la forma de lo que va a llegar. */
function Block({ style }: { style: ViewStyle }) {
  const { colors } = useTheme();
  return <View style={[{ backgroundColor: colors.surface1, borderRadius: radius.md }, style]} />;
}

const HIDDEN = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;
const list = (count: number) => Array.from({ length: count }, (_, i) => i);

/** Filas con foto (pedidos, líneas) mientras cargan. */
export function RowSkeleton({ rows }: { rows: number }) {
  return (
    <View {...HIDDEN} style={{ gap: space[5] }}>
      {list(rows).map((row) => (
        <View key={row} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Block style={{ width: size.avatarLg, height: size.avatarLg }} />
          <View style={{ flex: 1, gap: space[2] }}>
            <Block style={{ width: '70%', height: space[3] }} />
            <Block style={{ width: '40%', height: space[3] }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** La cuadrícula de productos mientras carga. */
export function GridSkeleton() {
  return (
    <View {...HIDDEN} style={{ gap: space[5] }}>
      {list(3).map((row) => (
        <View key={row} style={{ flexDirection: 'row', gap: space[3] }}>
          {list(2).map((column) => (
            <View key={column} style={{ flex: 1, gap: space[2] }}>
              <Block style={{ aspectRatio: 4 / 5, borderRadius: radius.lg }} />
              <Block style={{ width: '40%', height: space[3] }} />
              <Block style={{ width: '80%', height: space[3] }} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** La ficha de un producto mientras carga. */
export function ProductSkeleton() {
  return (
    <View {...HIDDEN} style={{ gap: space[4] }}>
      <Block style={{ aspectRatio: 1, borderRadius: radius.lg }} />
      <Block style={{ width: '35%', height: space[6] }} />
      <Block style={{ width: '75%', height: space[4] }} />
    </View>
  );
}
