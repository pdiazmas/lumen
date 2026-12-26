import { useId, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';
import { StatusText } from './StatusText';
import { Text } from './Text';
import { useTheme } from '../theme';
import { radius, space, textStyle } from '../tokens';

export interface OtpFieldProps {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  label: string;
  autoFocus?: boolean;
  /** Por qué no vale el código: se pinta debajo y queda unido al campo. */
  error?: string | null;
}

const BOX = { maxWidth: 46, height: 58 };

/**
 * Código de un solo uso: casillas de 46 × 58 en Geist Mono, más estrechas si no caben. Un solo campo de texto invisible
 * recibe lo que se escribe, se pega o rellena el iPhone desde el SMS; las casillas solo lo
 * muestran. Así borrar, pegar y autorrellenar nunca descolocan las cifras.
 */
export function OtpField({ value, onChange, length = 6, label, autoFocus, error }: OtpFieldProps) {
  const { colors } = useTheme();
  const messageId = `${useId()}-message`;
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const digits = value.slice(0, length).split('');
  const current = Math.min(digits.length, length - 1);
  return (
    <View style={{ gap: space[2], alignSelf: 'stretch' }}>
      <Pressable
        onPress={() => input.current?.focus()}
        accessible={false}
        focusable={false}
        style={{ alignSelf: 'stretch', maxWidth: length * BOX.maxWidth + (length - 1) * space[2] }}
      >
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          {Array.from({ length }, (_, i) => (
            <View
              key={i}
              style={{
                ...BOX,
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: radius.md,
                borderWidth: focused && i === current ? 2 : 1,
                borderColor: focused && i === current ? colors.focus : colors.borderStrong,
                backgroundColor: colors.surface1,
              }}
            >
              <Text style={[textStyle('mono'), { fontSize: 24, color: colors.ink }]}>
                {digits[i] ?? ''}
              </Text>
            </View>
          ))}
        </View>
        <TextInput
          ref={input}
          accessibilityLabel={label}
          accessibilityHint={error ?? undefined}
          aria-invalid={!!error}
          {...(error ? { 'aria-describedby': messageId } : null)}
          autoFocus={autoFocus}
          value={value}
          onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, length))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete={Platform.OS === 'web' ? 'one-time-code' : 'sms-otp'}
          autoCorrect={false}
          spellCheck={false}
          caretHidden
          style={{ position: 'absolute', inset: 0, opacity: 0.011, color: 'transparent' }}
        />
      </Pressable>
      <StatusText nativeID={messageId} variant="bodySm" message={error} />
    </View>
  );
}
