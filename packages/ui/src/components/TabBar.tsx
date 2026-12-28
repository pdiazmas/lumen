import { useState } from 'react';
import { Animated, Pressable, View, type PressableProps } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space } from '../tokens';
import { Dot } from './Dot';
import { useFocusRing } from './focus';
import { Icon, type AnyIconName } from './Icon';
import { useTabProps } from './tabs';
import { Text } from './Text';

export interface TabItem {
  key: string;
  label: string;
  icon: AnyIconName;
  /** Dentro hay algo sin ver: un punto junto al icono, y lo que dice el lector de pantalla. */
  news?: string;
}

/**
 * Hueco de cada pestaña y del botón del centro. Es el mismo para todos: en el móvil el ancho mínimo
 * se suma antes de repartir el resto, y si uno no lo tuviera saldría más estrecho y el resalte, que
 * cuenta con huecos iguales, quedaría descentrado.
 */
const SLOT = {
  flex: 1,
  minWidth: size.touch,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

interface TabProps {
  item: TabItem;
  testID: string;
  a11y: PressableProps;
  active: boolean;
  onPress: () => void;
}

function Tab({ item, testID, a11y, active, onPress }: TabProps) {
  const { colors, highContrast } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const tone = active ? 'ink' : 'inkSubtle';
  // Con «Alto contraste» las dos tintas son la misma: la abierta se marca además con una raya.
  const underline = active && highContrast;
  return (
    <Pressable
      {...a11y}
      aria-current={active ? 'page' : undefined}
      onPress={onPress}
      testID={testID}
      {...focusProps}
      style={[
        {
          ...SLOT,
          gap: 3,
          borderRadius: radius.full,
        },
        focusStyle,
      ]}
    >
      <View>
        <Icon name={item.icon} tone={tone} strokeWidth={active ? 2.4 : 2} />
        {item.news ? <Dot style={{ top: -2, right: -6 }} /> : null}
      </View>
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
    // Ocupa todo su hueco, como las pestañas: así el lector de pantalla lo encuentra entre ellas y no
    // al final, y se acierta mejor con el dedo.
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      accessibilityShowsLargeContentViewer
      accessibilityLargeContentTitle={label}
      onPress={onPress}
      testID="tab-center"
      {...focusProps}
      style={SLOT}
    >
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
      <View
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
      </View>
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
    </Pressable>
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

/** Grosor del borde de la cápsula. */
const BORDER = 1;

/** Aire entre el borde de la cápsula y el resalte de la pestaña abierta. */
const HIGHLIGHT_INSET = space[1];

/**
 * El resalte de la pestaña abierta: una pastilla detrás del icono y el nombre. Quieto se coloca sin
 * medir nada, así que sale ya en su sitio con la pantalla que entra; siguiendo al dedo necesita el
 * ancho del hueco (`slot`).
 */
function Highlight({ at, slots, slot }: { at: TabBarPosition; slots: number; slot: number }) {
  const { colors } = useTheme();
  const still = typeof at === 'number';
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: HIGHLIGHT_INSET,
        bottom: HIGHLIGHT_INSET,
        left: HIGHLIGHT_INSET,
        right: HIGHLIGHT_INSET,
      }}
    >
      <Animated.View
        // Otra vista al pasar de seguir al dedo a estar quieto: no hereda lo que ya se había movido.
        key={still ? 'still' : 'following'}
        testID="highlight"
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: still ? `${(at * 100) / slots}%` : 0,
          width: `${100 / slots}%`,
          borderRadius: radius.full,
          backgroundColor: colors.surface2,
          transform: still ? [] : [{ translateX: Animated.multiply(at, slot) }],
        }}
      />
    </View>
  );
}

/** Sitio de la pestaña resaltada, contando desde 0; animado, entre dos mientras se pasa de una a otra. */
export type TabBarPosition = number | Animated.AnimatedInterpolation<number>;

/**
 * Barra de pestañas de la app (TRV-01): los pilares activos (TRV-18) o las secciones de uno. Con
 * `center`, las pestañas se reparten a los lados de un botón redondo.
 */
export function TabBar({
  items,
  active,
  onSelect,
  label,
  backdrop,
  center,
  highlight,
  testID = 'tab',
}: {
  items: TabItem[];
  active?: string;
  onSelect: (key: string) => void;
  /** Nombre de la barra para el lector de pantalla, en el idioma de la app. */
  label: string;
  /** Fondo de la franja tras la cápsula, si la pantalla de debajo no usa el de LUMEN. */
  backdrop?: string;
  /** Botón del centro («Más»). */
  center?: TabBarCenter;
  /** Dónde va el resalte si acompaña al dedo; si no, en la pestaña abierta. */
  highlight?: TabBarPosition;
  /** Con qué empieza el identificador de cada pestaña. */
  testID?: string;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const tabProps = useTabProps(items.length);
  const [left, right] = sides(items, center);
  const index = items.findIndex((item) => item.key === active);
  // El botón del centro ocupa un hueco más.
  const open = center && index >= left.length ? index + 1 : index;
  const at = highlight ?? (index < 0 ? undefined : open);
  const slots = items.length + (center ? 1 : 0);
  const capsule = (tabs: TabItem[]) =>
    tabs.map((item) => (
      <Tab
        key={item.key}
        item={item}
        testID={`${testID}-${item.key}`}
        a11y={tabProps(item.news ?? item.label, item.key === active, items.indexOf(item))}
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
        onLayout={(e) => setWidth(e.nativeEvent.layout.width - 2 * (space[1] + BORDER))}
        style={{
          flexDirection: 'row',
          height: size.tabbar,
          paddingHorizontal: space[1],
          borderRadius: radius.full,
          backgroundColor: colors.surface1,
          borderWidth: BORDER,
          borderColor: colors.border,
        }}
      >
        {at === undefined ? null : <Highlight at={at} slots={slots} slot={width / slots} />}
        {capsule(left)}
        {center ? <CenterButton {...center} fill={colors.ink} ink={colors.surface0} /> : null}
        {capsule(right)}
      </View>
    </View>
  );
}
