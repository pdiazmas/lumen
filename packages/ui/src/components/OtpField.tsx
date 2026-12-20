import { useRef, type ComponentRef } from 'react';
import { TextInput, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space, textStyle } from '../tokens';

export interface OtpFieldProps {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  label: string;
}

/** Código de un solo uso: casillas de 46 × 58 en Geist Mono; acepta pegar el código entero. */
export function OtpField({ value, onChange, length = 6, label }: OtpFieldProps) {
  const { colors } = useTheme();
  const refs = useRef<(ComponentRef<typeof TextInput> | null)[]>([]);
  const digits = value.padEnd(length, ' ').slice(0, length).split('');
  const set = (i: number, text: string) => {
    const clean = text.replace(/\D/g, '');
    if (clean.length > 1) {
      onChange(clean.slice(0, length));
      refs.current[Math.min(clean.length, length) - 1]?.focus();
      return;
    }
    const next = digits
      .map((d, j) => (j === i ? clean || ' ' : d))
      .join('')
      .trimEnd();
    onChange(next.replace(/ /g, ''));
    if (clean && i < length - 1) refs.current[i + 1]?.focus();
  };
  return (
    <View accessibilityLabel={label} style={{ flexDirection: 'row', gap: space[2] }}>
      {digits.map((d, i) => (
        <TextInput
          key={i}
          ref={(r) => {
            refs.current[i] = r;
          }}
          accessibilityLabel={`${label}, ${i + 1} de ${length}`}
          value={d.trim()}
          onChangeText={(t) => set(i, t)}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete={i === 0 ? 'sms-otp' : 'off'}
          maxLength={i === 0 ? length : 1}
          style={[
            textStyle('mono'),
            {
              width: 46,
              height: 58,
              textAlign: 'center',
              fontSize: 24,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.borderStrong,
              backgroundColor: colors.surface1,
              color: colors.ink,
            },
          ]}
        />
      ))}
    </View>
  );
}
