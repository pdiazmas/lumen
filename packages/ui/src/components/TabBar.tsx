import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space } from '../tokens';
import { Dot } from './Dot';
import { useFocusRing } from './focus';
import { Icon, type AnyIconName } from './Icon';
import { Text } from './Text';

export interface TabItem {
  key: string;
  label: string;
  icon: AnyIconName;
}

interface TabProps {
  item: TabItem;
  active: boolean;
  onPress: () => void;
}

function Tab({ item, active, onPress }: TabProps) {
  const { colors, highContrast } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const tone = active ? 'ink' : 'inkSubtle';
  // Con «Alto contraste» las dos tintas son la misma: la abierta se marca además con una raya.
  const underline = active && highContrast;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      aria-selected={active}
      // Con letra grande, mantener pulsado enseña la pestaña en grande (iOS): la barra no crece.
      accessibilityShowsLargeContentViewer
      accessibilityLargeContentTitle={item.label}
      aria-current={active ? 'page' : undefined}
      onPress={onPress}
      testID={`tab-${item.key}`}
      {...focusProps}
      style={[
        { flex: 1, gap: 3, minWidth: size.touch, alignItems: 'center', justifyContent: 'center' },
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
      {underline ? (
        <View
          testID="tab-underline"
          style={{
            position: 'absolute',
            bottom: 4,
            width: size.icon,
            height: 2,
            borderRadius: 1,
            backgroundColor: colors.ink,
          }}
        />
      ) : null}
    </Pressable>
  );
}

export interface TabBarCenter {
  label: string;
  /** Lo que está abierto vive dentro de este botón, no en una pestaña de la barra. */
  active?: boolean;
  /** Dentro hay algo sin ver. Se dice también en `label`. */
  dot?: boolean;
  onPress: () => void;
}

const CENTER_SIZE = 44;
/** Aro que rodea al botón del centro cuando lo que está abierto salió de él. */
const RING_GAP = 3;
const RING_WIDTH = 2;
const RING_SIZE = CENTER_SIZE + 2 * (RING_GAP + RING_WIDTH);

/** Botón redondo del centro de la barra: abre lo que no cabe en ella. */
function CenterButton({
  label,
  active,
  dot,
  onPress,
  fill,
  ink,
}: TabBarCenter & { fill: string; ink: string }) {
  const { focusProps, focusStyle } = useFocusRing();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      {active ? (
        <View
          pointerEvents="none"
          testID="tab-center-ring"
          style={{
            position: 'absolute',
            width: RING_SIZE,
            height: RING_SIZE,
            borderRadius: radius.full,
            borderWidth: RING_WIDTH,
            borderColor: fill,
          }}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        accessibilityShowsLargeContentViewer
        accessibilityLargeContentTitle={label}
        onPress={onPress}
        testID="tab-center"
        hitSlop={space[1]}
        {...focusProps}
        style={[
          {
            width: CENTER_SIZE,
            height: CENTER_SIZE,
            borderRadius: radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: fill,
          },
          focusStyle,
        ]}
      >
        <Icon name="anadir" size={24} color={ink} strokeWidth={2.4} />
      </Pressable>
      {dot ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', width: CENTER_SIZE, height: CENTER_SIZE }}
        >
          {/* El aro del color del fondo lo separa del botón, que es del mismo color. */}
          <Dot
            testID="tab-center-dot"
            style={{ top: -3, right: -3, width: 14, height: 14, borderWidth: 3, borderColor: ink }}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Con botón central, la mitad de las pestañas va a cada lado. */
function sides<T>(items: T[], center: unknown): [T[], T[]] {
  if (!center) return [items, []];
  const half = Math.ceil(items.length / 2);
  return [items.slice(0, half), items.slice(half)];
}

/** Lo que ocupa la barra: la cápsula y el aire que la separa de lo que tiene debajo. */
export const TAB_BAR_HEIGHT = size.tabbar + space[2];

/**
 * Barra de pilares, arriba de la pantalla (TRV-01). Solo recibe los pilares activos (TRV-18). Con `center`, las
 * pestañas se reparten a los lados de un botón redondo.
 */
export function TabBar({
  items,
  active,
  onSelect,
  label,
  backdrop,
  center,
}: {
  items: TabItem[];
  active: string;
  onSelect: (key: string) => void;
  /** Nombre de la barra para el lector de pantalla, en el idioma de la app. */
  label: string;
  /** Fondo de la franja tras la cápsula, si la pantalla de debajo no usa el de LUMEN. */
  backdrop?: string;
  /** Botón del centro («Más»). */
  center?: TabBarCenter;
}) {
  const { colors } = useTheme();
  const [left, right] = sides(items, center);
  const capsule = (tabs: TabItem[]) =>
    tabs.map((item) => (
      <Tab
        key={item.key}
        item={item}
        active={item.key === active}
        onPress={() => onSelect(item.key)}
      />
    ));
  return (
    // La barra flota sobre el fondo como una cápsula, separada de los bordes, como piden las guías
    // actuales de iOS y de Material: se distingue del contenido sin una raya de lado a lado.
    <View
      style={{
        // El mismo margen que el contenido: la cápsula no sobresale de lo que tiene debajo.
        paddingHorizontal: space[5],
        paddingBottom: space[2],
        backgroundColor: backdrop ?? colors.surface0,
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
        {capsule(left)}
        {center ? <CenterButton {...center} fill={colors.ink} ink={colors.surface0} /> : null}
        {capsule(right)}
      </View>
    </View>
  );
}
