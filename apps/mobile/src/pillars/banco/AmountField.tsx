import { Text, size, space, textStyle, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { TextInput, View } from 'react-native';

const AMOUNT_MAX_LENGTH = 8;

/**
 * Importe en grande y centrado (m-ban-importe): es lo único que importa en la pantalla. Debajo va
 * la ayuda o el error, que también oye el lector de pantalla.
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
  const message = error ?? help;
  return (
    <View style={{ alignItems: 'center', gap: space[2], paddingVertical: space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <TextInput
          accessibilityLabel={t('banco.amount')}
          accessibilityHint={message}
          aria-invalid={!!error}
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          maxLength={AMOUNT_MAX_LENGTH}
          placeholder="0"
          placeholderTextColor={colors.inkSubtle}
          autoFocus={autoFocus}
          style={[
            textStyle('amountXl'),
            { minHeight: size.control, minWidth: size.control, textAlign: 'center' },
            { color: error ? colors.danger : colors.ink },
          ]}
        />
        <Text variant="amountXl" tone="inkSubtle" accessibilityElementsHidden>
          €
        </Text>
      </View>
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
