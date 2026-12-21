import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { useFocusRing } from './focus';
import { Text } from './Text';

export interface Mode {
  key: string;
  label: string;
}

function ModeButton({
  mode,
  active,
  fill,
  onPress,
}: {
  mode: Mode;
  active: boolean;
  fill: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={mode.label}
      accessibilityState={{ selected: active }}
      aria-pressed={active}
      onPress={onPress}
      hitSlop={4}
      {...focusProps}
      style={[
        {
          minHeight: 36,
          paddingHorizontal: fill ? space[3] : space[4],
          // Cada botón mide lo que su texto y reparte el sobrante: todos con la misma letra.
          flexGrow: fill ? 1 : undefined,
          alignItems: 'center',
          borderRadius: radius.full,
          justifyContent: 'center',
          backgroundColor: active ? colors.ink : 'transparent',
        },
        focusStyle,
      ]}
    >
      <Text
        variant="body"
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        style={{
          fontFamily: 'Geist_500Medium',
          fontSize: fill ? 13 : 14,
          lineHeight: 18,
          color: active ? colors.inkInverse : colors.inkMuted,
        }}
      >
        {mode.label}
      </Text>
    </Pressable>
  );
}

/** Selector de modo (Social, Citas, Trabajo) con nota de privacidad (NUC-09, NUC-10). */
export function ModeSwitcher({
  modes,
  active,
  onChange,
  note,
}: {
  modes: Mode[];
  active: string;
  onChange: (key: string) => void;
  note?: string;
}) {
  const { colors } = useTheme();
  // Con cuatro o más opciones ocupa todo el ancho y las reparte: si no, se sale de la pantalla.
  const fill = modes.length >= 4;
  return (
    <View style={{ gap: space[2] }}>
      <View
        accessibilityRole="radiogroup"
        style={{
          flexDirection: 'row',
          padding: 4,
          gap: 2,
          borderRadius: radius.full,
          backgroundColor: colors.surface1,
          alignSelf: fill ? 'stretch' : 'flex-start',
        }}
      >
        {modes.map((m) => (
          <ModeButton
            key={m.key}
            mode={m}
            active={m.key === active}
            fill={fill}
            onPress={() => onChange(m.key)}
          />
        ))}
      </View>
      {note ? (
        <Text variant="bodySm" tone="inkMuted">
          {note}
        </Text>
      ) : null}
    </View>
  );
}
