import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface TabItem {
  key: string;
  label: string;
  icon: IconName;
}

function Tab({ item, active, onPress }: { item: TabItem; active: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const tone = active ? 'ink' : 'inkSubtle';
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      aria-current={active ? 'page' : undefined}
      onPress={onPress}
      testID={`tab-${item.key}`}
      {...focusProps}
      style={[
        { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minWidth: size.touch },
        focusStyle,
      ]}
    >
      <Icon name={item.icon} tone={tone} strokeWidth={active ? 2.4 : 2} />
      <Text
        variant="caption"
        maxFontSizeMultiplier={1.3}
        // Con letra grande una etiqueta larga se acorta: partirla en dos líneas descoloca los iconos.
        numberOfLines={1}
        // Antes de cortar una etiqueta con puntos suspensivos, se encoge un poco.
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={{ fontSize: 11.5, lineHeight: 14, color: active ? colors.ink : colors.inkSubtle }}
      >
        {item.label}
      </Text>
    </Pressable>
  );
}

/** Barra inferior de pilares (TRV-01). Solo recibe los pilares activos (TRV-18). */
export function TabBar({
  items,
  active,
  onSelect,
  label,
  bottomInset = 0,
}: {
  items: TabItem[];
  active: string;
  onSelect: (key: string) => void;
  /** Nombre de la barra para el lector de pantalla, en el idioma de la app. */
  label: string;
  bottomInset?: number;
}) {
  const { colors } = useTheme();
  return (
    // La barra flota sobre el fondo como una cápsula, separada de los bordes, como piden las guías
    // actuales de iOS y de Material: se distingue del contenido sin una raya de lado a lado.
    <View
      style={{
        // El mismo margen que el contenido: la cápsula no sobresale de lo que tiene encima.
        paddingHorizontal: space[5],
        paddingTop: space[2],
        paddingBottom: Math.max(bottomInset, space[2]),
        backgroundColor: colors.surface0,
      }}
    >
      <View
        accessibilityRole="tablist"
        accessibilityLabel={label}
        style={{
          flexDirection: 'row',
          height: size.tabbar,
          paddingHorizontal: space[1],
          borderRadius: radius.full,
          backgroundColor: colors.surface1,
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        {items.map((item) => (
          <Tab
            key={item.key}
            item={item}
            active={item.key === active}
            onPress={() => onSelect(item.key)}
          />
        ))}
      </View>
    </View>
  );
}
