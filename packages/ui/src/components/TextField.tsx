import { useId } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space, textStyle } from '../tokens';
import { useFocusRing } from './focus';
import { Text } from './Text';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  help?: string;
  error?: string;
  mono?: boolean;
}

/** Campo de texto con etiqueta visible, ayuda y error anunciados al lector de pantalla. */
export function TextField({ label, help, error, mono, ...rest }: TextFieldProps) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const id = useId();
  const message = error ?? help;
  return (
    <View style={{ gap: space[2], alignSelf: 'stretch' }}>
      <Text
        variant="bodySm"
        tone="inkMuted"
        nativeID={`${id}-label`}
        style={{ fontFamily: textStyle('caption').fontFamily, fontSize: 13, lineHeight: 16 }}
      >
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityLabelledBy={`${id}-label`}
        accessibilityHint={message}
        aria-invalid={!!error}
        placeholderTextColor={colors.inkSubtle}
        {...focusProps}
        {...rest}
        style={[
          textStyle(mono ? 'mono' : 'bodyLg'),
          {
            minHeight: size.control,
            paddingHorizontal: space[4],
            borderRadius: radius.md,
            borderWidth: error ? 2 : 1,
            borderColor: error ? colors.danger : colors.borderStrong,
            backgroundColor: colors.surface1,
            color: colors.ink,
          },
          mono ? { fontSize: 15, letterSpacing: 0.3 } : null,
          focusStyle,
        ]}
      />
      {message ? (
        <Text
          variant="bodySm"
          tone={error ? 'danger' : 'inkMuted'}
          accessibilityLiveRegion={error ? 'polite' : 'none'}
        >
          {message}
        </Text>
      ) : null}
    </View>
  );
}
