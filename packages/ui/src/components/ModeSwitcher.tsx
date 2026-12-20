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
  onPress,
}: {
  mode: Mode;
  active: boolean;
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
          paddingHorizontal: space[4],
          borderRadius: radius.full,
          justifyContent: 'center',
          backgroundColor: active ? colors.ink : 'transparent',
        },
        focusStyle,
      ]}
    >
      <Text
        variant="body"
        style={{
          fontFamily: 'Geist_500Medium',
          fontSize: 14,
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
          alignSelf: 'flex-start',
        }}
      >
        {modes.map((m) => (
          <ModeButton
            key={m.key}
            mode={m}
            active={m.key === active}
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
