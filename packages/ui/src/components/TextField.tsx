import { useId, type ComponentRef, type Ref } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space, textStyle } from '../tokens';
import { useFocusRing } from './focus';
import { Icon } from './Icon';
import { StatusText } from './StatusText';
import { useControlFill } from './surface';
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
  /** Buscador: la pastilla con la lupa delante. Es el único aspecto de un campo de búsqueda. */
  search?: boolean;
  /** Campo de varias líneas que nace con una sola, como el de escribir en un chat. */
  compact?: boolean;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/** Hasta dónde crece un campo de mensaje antes de desplazarse por dentro. */
const PILL_MAX_HEIGHT = 132;

/** El texto crece con el del sistema, hasta el doble: sin tope llenaba el campo entero. */
const FONT_SCALE_MAX = 2;

/** Lado de la lupa del buscador. */
const ICON = 20;

/** Campo de texto con etiqueta visible, ayuda y error anunciados al lector de pantalla. */
export function TextField({
  label,
  help,
  error,
  mono,
  search,
  pill = search,
  compact,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const { colors, highContrast, skin, allowFontScaling, boldText } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const fill = useControlFill();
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
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          accessibilityLabel={label}
          accessibilityLabelledBy={pill ? undefined : `${id}-label`}
          accessibilityHint={message}
          aria-invalid={!!error}
          // Solo existe en la web: une el campo con su ayuda o su error.
          {...(message ? { 'aria-describedby': `${id}-message` } : null)}
          placeholderTextColor={colors.inkSubtle}
          maxFontSizeMultiplier={FONT_SCALE_MAX}
          allowFontScaling={allowFontScaling}
          clearButtonMode={search ? 'while-editing' : undefined}
          {...rest}
          onFocus={(event) => {
            focusProps.onFocus();
            onFocus?.(event);
          }}
          onBlur={(event) => {
            focusProps.onBlur();
            onBlur?.(event);
          }}
          style={[
            textStyle(mono ? 'mono' : 'bodyLg', boldText, skin?.sans),
            {
              minHeight: size.control,
              paddingHorizontal: space[4],
              borderRadius: skin ? radius.lg : radius.md,
              borderWidth: error ? 2 : 1,
              borderColor: error
                ? colors.danger
                : skin && !highContrast
                  ? fill
                  : colors.borderStrong,
              backgroundColor: skin ? fill : colors.surface1,
              color: colors.ink,
            },
            mono ? { fontSize: 15, letterSpacing: 0.3 } : null,
            // Un campo de varias líneas enseña desde vacío que cabe un párrafo.
            rest.multiline && !pill && !compact
              ? { minHeight: size.control * 2, paddingVertical: space[3], textAlignVertical: 'top' }
              : null,
            pill
              ? {
                  minHeight: skin ? 40 : 44,
                  borderRadius: skin ? radius.lg : radius.full,
                  borderWidth: error ? 2 : highContrast ? 1 : 0,
                  paddingVertical: space[2],
                }
              : null,
            // Varias líneas en una píldora (escribir un mensaje): crece hasta unas cinco líneas y
            // luego se desplaza por dentro; con más de una línea las esquinas dejan de ser un óvalo.
            pill && rest.multiline
              ? { maxHeight: PILL_MAX_HEIGHT, borderRadius: skin ? radius.lg : radius.xl }
              : null,
            rest.editable === false ? { opacity: 0.5 } : null,
            search ? { paddingLeft: space[4] + ICON + space[2] } : null,
            focusStyle,
          ]}
        />
        {pill && !rest.value && !rest.placeholder ? (
          // El texto de ejemplo va pintado encima y oculto al lector de pantalla: como `placeholder`
          // se leía dos veces, una como nombre y otra como si fuera texto escrito.
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              left: search ? space[4] + ICON + space[2] : space[4],
              right: space[4],
            }}
          >
            <Text
              variant="bodyLg"
              tone="inkSubtle"
              numberOfLines={1}
              maxFontSizeMultiplier={FONT_SCALE_MAX}
            >
              {label}
            </Text>
          </View>
        ) : null}
        {search ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: space[4] }}>
            <Icon name="buscar" size={ICON} tone="inkSubtle" />
          </View>
        ) : null}
      </View>
      {error ? (
        <StatusText nativeID={`${id}-message`} variant="bodySm" message={error} />
      ) : help ? (
        <Text nativeID={`${id}-message`} variant="bodySm" tone="inkMuted">
          {help}
        </Text>
      ) : null}
    </View>
  );
}
