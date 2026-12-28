import { MONEY_MAX_CENTS } from '@lumen/contracts';
import { Text, size, space, textStyle, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { Platform, TextInput, View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { isWrongAmount } from './money';

/** Cabe «10.000,00». */
const AMOUNT_MAX_LENGTH = 9;
/** La cifra ya es grande: con la letra al doble no cabría en un iPhone pequeño. */
const AMOUNT_SCALE_MAX = 1.4;

/**
 * Importe en grande y centrado (m-ban-importe): es lo único que importa en la pantalla. Debajo va
 * la ayuda o el error, que también oye el lector de pantalla. Un importe mal escrito lo dice él mismo.
 */
export function AmountField({
  value,
  onChangeText,
  help,
  error,
  autoFocus,
}: {
  value: string;
  onChangeText: (text: string) => void;
  help?: string;
  error?: string;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const euros = useEuros();
  const wrong =
    error ??
    (isWrongAmount(value)
      ? t('banco.amountRange', { min: euros(1), max: euros(MONEY_MAX_CENTS) })
      : undefined);
  const message = wrong ?? help;
  return (
    <View style={{ alignItems: 'center', gap: space[2], paddingVertical: space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], maxWidth: '100%' }}>
        <TextInput
          accessibilityLabel={t('banco.amountInEuros')}
          accessibilityHint={message}
          aria-invalid={!!wrong}
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          maxLength={AMOUNT_MAX_LENGTH}
          maxFontSizeMultiplier={AMOUNT_SCALE_MAX}
          placeholder="0"
          placeholderTextColor={colors.inkSubtle}
          autoFocus={autoFocus}
          style={[
            textStyle('amountXl'),
            { minHeight: size.control, minWidth: size.control, textAlign: 'center' },
            { flexShrink: 1 },
            // En la web un campo mide veinte letras: con el ancho de lo escrito, el símbolo va al lado.
            Platform.OS === 'web' && {
              width: `${Math.max(value.length, 1) + 0.5}ch` as `${number}%`,
            },
            { color: wrong ? colors.danger : colors.ink },
          ]}
        />
        <Text
          variant="amountXl"
          tone="inkSubtle"
          maxFontSizeMultiplier={AMOUNT_SCALE_MAX}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          €
        </Text>
      </View>
      {message ? (
        <Text
          variant="bodySm"
          tone={wrong ? 'danger' : 'inkMuted'}
          accessibilityLiveRegion={wrong ? 'polite' : 'none'}
        >
          {message}
        </Text>
      ) : null}
    </View>
  );
}
