import { useId, type ComponentRef, type Ref } from 'react';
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
  /**
   * Campo en pastilla sin etiqueta visible (lx-search: buscar, escribir un mensaje): la etiqueta va
   * dentro como texto de ejemplo y sigue siendo el nombre accesible.
   */
  pill?: boolean;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/** Campo de texto con etiqueta visible, ayuda y error anunciados al lector de pantalla. */
export function TextField({ label, help, error, mono, pill, ...rest }: TextFieldProps) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const id = useId();
  const message = error ?? help;
  return (
    <View style={{ gap: space[2], alignSelf: 'stretch' }}>
      {pill ? null : (
        <Text
          variant="bodySm"
          tone="inkMuted"
          nativeID={`${id}-label`}
          style={{ fontFamily: textStyle('caption').fontFamily, fontSize: 13, lineHeight: 16 }}
        >
          {label}
        </Text>
      )}
      <TextInput
        accessibilityLabel={label}
        accessibilityLabelledBy={pill ? undefined : `${id}-label`}
        placeholder={pill ? label : undefined}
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
          pill
            ? {
                minHeight: 44,
                borderRadius: radius.full,
                borderWidth: error ? 2 : 0,
                paddingVertical: space[2],
              }
            : null,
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
