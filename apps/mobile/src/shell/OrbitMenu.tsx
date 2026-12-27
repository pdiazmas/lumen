import { Dot, Icon, ListItem, Logo, Sheet, Text, fontFamily, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import type { NavItem } from './Sidebar';

const BUBBLE = 60;
const LABEL_WIDTH = 88;
const CENTER = 84;
const RADIUS_MAX = 150;
/** Paso entre una burbuja y la siguiente al salir del centro. */
const STAGGER = 0.06;
/** A partir de esta letra del sistema, los nombres no caben en el círculo. */
const LIST_FONT_SCALE = 1.3;

interface OrbitMenuProps {
  title: string;
  items: NavItem[];
  onSelect: (key: string) => void;
  onClose: () => void;
}

/**
 * El menú del botón central. En círculo, salvo con lector de pantalla (que lo leería por filas y no
 * en su orden) o con letra muy grande: entonces son las mismas opciones en una lista.
 */
export function OrbitMenu(props: OrbitMenuProps) {
  const { allowFontScaling } = useTheme();
  const { fontScale } = useWindowDimensions();
  const screenReader = useSystemAccessibility((s) => s.screenReader);
  const large = allowFontScaling && fontScale > LIST_FONT_SCALE;
  return screenReader || large ? <MenuList {...props} /> : <Orbit {...props} />;
}

function MenuList({ title, items, onSelect, onClose }: OrbitMenuProps) {
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View>
        {items.map((item, i) => (
          <ListItem
            key={item.key}
            icon={item.icon}
            title={item.spoken ?? item.label}
            chevron
            last={i === items.length - 1}
            onPress={() => onSelect(item.key)}
          />
        ))}
      </View>
    </Sheet>
  );
}

/** Dónde cae cada opción: repartidas en círculo, la primera arriba. */
export function orbit(count: number, radius: number) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI / 2;
    return { x: Math.round(radius * Math.cos(angle)), y: Math.round(radius * Math.sin(angle)) };
  });
}

/**
 * El menú en órbita (Pau, 24-12): el resto de LUMEN en círculo alrededor del logo, como
 * si todo orbitase en torno a él. Las burbujas salen del centro a su sitio; con «reducir
 * movimiento» aparecen ya colocadas.
 */
function Orbit({ title, items, onSelect, onClose }: OrbitMenuProps) {
  const { t } = useTranslation();
  const { colors, reduceMotion } = useTheme();
  const { width, height } = useWindowDimensions();
  const out = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(out, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.back(1.4)),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [out, reduceMotion]);

  // En un móvil estrecho el círculo se cierra lo justo para que los textos no se salgan.
  const radius = Math.min(RADIUS_MAX, width / 2 - LABEL_WIDTH / 2 - space[2], height / 2 - BUBBLE);
  const places = orbit(items.length, radius);
  const centered = (size: number) => ({
    position: 'absolute' as const,
    left: width / 2 - size / 2,
    top: height / 2 - size / 2,
  });
  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View
        accessibilityLabel={title}
        onAccessibilityEscape={onClose}
        style={{ flex: 1, backgroundColor: colors.surface0 }}
      >
        {/* Tocar fuera cierra; con lector de pantalla se cierra en el centro o con el gesto de escape. */}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onStartShouldSetResponder={() => true}
          onResponderRelease={onClose}
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
        />
        {/* La órbita. */}
        <Animated.View
          pointerEvents="none"
          style={{
            ...centered(radius * 2),
            width: radius * 2,
            height: radius * 2,
            borderRadius: radius,
            borderWidth: 1,
            borderColor: colors.border,
            opacity: out,
            transform: [{ scale: out }],
          }}
        />
        {items.map((item, i) => {
          const place = places[i]!;
          // Cada burbuja sale un poco después que la anterior.
          const from = Math.min(i * STAGGER, 0.5);
          const progress = out.interpolate({
            inputRange: [0, from, 1],
            outputRange: [0, 0, 1],
            extrapolate: 'clamp',
          });
          return (
            <Animated.View
              key={item.key}
              style={{
                ...centered(LABEL_WIDTH),
                width: LABEL_WIDTH,
                // El círculo de la burbuja queda centrado en su punto; el texto cuelga debajo.
                marginTop: (LABEL_WIDTH - BUBBLE) / 2,
                opacity: progress,
                transform: [
                  { translateX: Animated.multiply(progress, place.x) },
                  { translateY: Animated.multiply(progress, place.y) },
                  { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                ],
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.spoken ?? item.label}
                testID={`orbit-${item.key}`}
                onPress={() => onSelect(item.key)}
                style={({ pressed }) => ({
                  alignItems: 'center',
                  gap: space[1],
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <View
                  style={{
                    width: BUBBLE,
                    height: BUBBLE,
                    borderRadius: BUBBLE / 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.surface2,
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <Icon name={item.icon} size={26} color={colors.ink} />
                  {item.spoken ? (
                    <Dot style={{ top: 12, right: 12, width: 10, height: 10 }} />
                  ) : null}
                </View>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={{
                    fontSize: 12,
                    lineHeight: 16,
                    fontFamily: fontFamily('sans', '600'),
                    color: colors.ink,
                    textAlign: 'center',
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            </Animated.View>
          );
        })}
        {/* LUMEN en el centro: tocarlo cierra el menú. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          testID="orbit-close"
          onPress={onClose}
          style={{
            ...centered(CENTER),
            width: CENTER,
            height: CENTER,
            borderRadius: CENTER / 2,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surface1,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Logo height={16} />
        </Pressable>
      </View>
    </Modal>
  );
}
