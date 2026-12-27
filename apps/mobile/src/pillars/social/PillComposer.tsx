import { Text, fontFamily, onMedia, space, useTheme, StatusText } from '@lumen/ui';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, TextInput, View } from 'react-native';

const HEIGHT = 44;

/**
 * Caja de una línea en forma de pastilla, con su acción a la derecha (comentar, responder a una
 * historia). Sobre una foto (`onMedia`) el borde y el texto son claros.
 */
export function PillComposer({
  label,
  value,
  onChangeText,
  action,
  onSubmit,
  onFocus,
  onBlur,
  maxLength,
  leading,
  note,
  failed,
  media,
  inputRef,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  /** Texto del botón de enviar. */
  action: string;
  /** Sin función, el botón queda apagado. */
  onSubmit?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  maxLength?: number;
  leading?: ReactNode;
  /** Aviso bajo la caja (enviado, fallo). */
  note?: string;
  failed?: boolean;
  /** Va sobre una foto o un vídeo. */
  media?: boolean;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
}) {
  const { colors, palette, font } = usePalette(media);
  return (
    <View style={{ gap: space[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        {leading}
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            minHeight: HEIGHT,
            borderRadius: HEIGHT / 2,
            borderWidth: 1,
            borderColor: palette.border,
            paddingHorizontal: space[4],
            gap: space[2],
          }}
        >
          {value ? null : (
            // Texto de ejemplo pintado encima y oculto al lector: como `placeholder` se leía como
            // si fuera texto escrito.
            <Text
              numberOfLines={1}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: 'absolute',
                left: space[4],
                right: space[4],
                color: palette.placeholder,
                fontFamily: font,
                fontSize: 14,
              }}
            >
              {label}
            </Text>
          )}
          <TextInput
            ref={inputRef}
            accessibilityLabel={label}
            value={value}
            onChangeText={onChangeText}
            maxLength={maxLength}
            returnKeyType="send"
            onSubmitEditing={onSubmit}
            onFocus={onFocus}
            onBlur={onBlur}
            maxFontSizeMultiplier={1.4}
            style={{
              flex: 1,
              minWidth: 0,
              color: palette.text,
              fontFamily: font,
              fontSize: 14,
              paddingVertical: 0,
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action}
            accessibilityState={{ disabled: !onSubmit }}
            disabled={!onSubmit}
            onPress={onSubmit}
            hitSlop={space[2]}
          >
            <Text variant="label" style={{ color: palette.action, opacity: onSubmit ? 1 : 0.4 }}>
              {action}
            </Text>
          </Pressable>
        </View>
      </View>
      <StatusText
        variant="caption"
        style={{ color: failed ? colors.danger : palette.placeholder }}
        message={note}
      />
    </View>
  );
}

function usePalette(media?: boolean) {
  const { colors, skin } = useTheme();
  const font = skin?.sans['400'] ?? fontFamily('sans', '400');
  const light = onMedia.color;
  const palette = media
    ? { border: light, placeholder: light, text: light, action: light }
    : {
        border: colors.border,
        placeholder: colors.inkMuted,
        text: colors.ink,
        action: skin?.link ?? colors.ink,
      };
  return { colors, palette, font };
}

/** Lo que queda en la caja cuando llega la respuesta: lo enviado se va, lo escrito mientras tanto no. */
export const rest = (now: string, sent: string) => (now.trim() === sent ? '' : now);
