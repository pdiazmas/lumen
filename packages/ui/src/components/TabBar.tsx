import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { useTheme } from '../theme';
import { colors as palette, radius, size, space } from '../tokens';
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

/** Lo que comparten las dos barras: el área pulsable de una pestaña y cómo se anuncia. */
function TabButton({
  item,
  active,
  onPress,
  style,
  children,
}: TabProps & { style?: ViewStyle; children: ReactNode }) {
  const { focusProps, focusStyle } = useFocusRing();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      // Con letra grande, mantener pulsado enseña la pestaña en grande (iOS): la barra no crece.
      accessibilityShowsLargeContentViewer
      accessibilityLargeContentTitle={item.label}
      aria-current={active ? 'page' : undefined}
      onPress={onPress}
      testID={`tab-${item.key}`}
      {...focusProps}
      style={[{ flex: 1, alignItems: 'center', justifyContent: 'center' }, style, focusStyle]}
    >
      {children}
    </Pressable>
  );
}

function Tab({ item, active, onPress }: TabProps) {
  const { colors } = useTheme();
  const tone = active ? 'ink' : 'inkSubtle';
  return (
    <TabButton
      item={item}
      active={active}
      onPress={onPress}
      style={{ gap: 3, minWidth: size.touch }}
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
    </TabButton>
  );
}

const FLAT_HEIGHT = 56;
const OUTLINE_ONLY = new Set<AnyIconName>(['buscar', 'reproducir', 'video', 'plusSquare']);

/** Pestaña de la barra plana (piel de Órbita): solo el icono, relleno en la sección abierta. */
function FlatTab({
  item,
  active,
  color,
  onPress,
}: {
  item: TabItem;
  active: boolean;
  color: string;
  onPress: () => void;
}) {
  // Los iconos con un dibujo dentro (lupa, reproducir, crear) no se rellenan: engordan el trazo.
  const outline = OUTLINE_ONLY.has(item.icon);
  return (
    <TabButton item={item} active={active} onPress={onPress}>
      <Icon
        name={item.icon}
        size={27}
        color={color}
        solid={active && !outline}
        strokeWidth={active && outline ? 2.8 : undefined}
      />
    </TabButton>
  );
}

export interface TabBarCenter {
  label: string;
  /** Lo que está abierto vive dentro de este botón, no en una pestaña de la barra. */
  active?: boolean;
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
    </View>
  );
}

/** Con botón central, la mitad de las pestañas va a cada lado. */
function sides<T>(items: T[], center: unknown): [T[], T[]] {
  if (!center) return [items, []];
  const half = Math.ceil(items.length / 2);
  return [items.slice(0, half), items.slice(half)];
}

/**
 * Barra inferior de pilares (TRV-01). Solo recibe los pilares activos (TRV-18). Con `center`, las
 * pestañas se reparten a los lados de un botón redondo.
 */
export function TabBar({
  items,
  active,
  onSelect,
  label,
  bottomInset = 0,
  onMedia,
  backdrop,
  center,
}: {
  items: TabItem[];
  active: string;
  onSelect: (key: string) => void;
  /** Nombre de la barra para el lector de pantalla, en el idioma de la app. */
  label: string;
  bottomInset?: number;
  /** Sobre vídeo a pantalla completa (Reels): la barra plana va en negro con iconos blancos. */
  onMedia?: boolean;
  /** Fondo de la franja tras la cápsula, si la pantalla de encima no usa el de LUMEN. */
  backdrop?: string;
  /** Botón del centro («Más»). */
  center?: TabBarCenter;
}) {
  const { colors, skin } = useTheme();
  const [left, right] = sides(items, center);
  if (skin) {
    const tone = onMedia ? palette.dark : colors;
    const flat = (tabs: TabItem[]) =>
      tabs.map((item) => (
        <FlatTab
          key={item.key}
          item={item}
          active={item.key === active}
          color={tone.ink}
          onPress={() => onSelect(item.key)}
        />
      ));
    return (
      <View
        accessibilityRole="tablist"
        accessibilityLabel={label}
        style={{
          flexDirection: 'row',
          height: FLAT_HEIGHT + bottomInset,
          paddingBottom: bottomInset,
          backgroundColor: tone.surface0,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: tone.border,
        }}
      >
        {flat(left)}
        {center ? <CenterButton {...center} fill={tone.ink} ink={tone.surface0} /> : null}
        {flat(right)}
      </View>
    );
  }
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
        // El mismo margen que el contenido: la cápsula no sobresale de lo que tiene encima.
        paddingHorizontal: space[5],
        paddingTop: space[2],
        paddingBottom: Math.max(bottomInset, space[2]),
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
