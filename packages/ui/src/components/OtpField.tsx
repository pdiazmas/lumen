import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text } from './Text';
import { useTheme } from '../theme';
import { radius, space, textStyle } from '../tokens';

export interface OtpFieldProps {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  label: string;
  autoFocus?: boolean;
}

const BOX = { width: 46, height: 58 };

/**
 * Código de un solo uso: casillas de 46 × 58 en Geist Mono. Un solo campo de texto invisible
 * recibe lo que se escribe, se pega o rellena el iPhone desde el SMS; las casillas solo lo
 * muestran. Así borrar, pegar y autorrellenar nunca descolocan las cifras.
 */
export function OtpField({ value, onChange, length = 6, label, autoFocus }: OtpFieldProps) {
  const { colors } = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const digits = value.slice(0, length).split('');
  const current = Math.min(digits.length, length - 1);
  return (
    <Pressable
      onPress={() => input.current?.focus()}
      accessible={false}
      style={{ alignSelf: 'flex-start' }}
    >
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        {Array.from({ length }, (_, i) => (
          <View
            key={i}
            style={{
              ...BOX,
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
        autoFocus={autoFocus}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, length))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        caretHidden
        style={{ position: 'absolute', inset: 0, opacity: 0.011, color: 'transparent' }}
      />
    </Pressable>
  );
}
