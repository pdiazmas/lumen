import { View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Icon } from './Icon';
import { Text } from './Text';

export interface ChatBubbleProps {
  text?: string;
  time: string;
  mine?: boolean;
  /** Burbuja de pago: importe destacado con borde (MSG-29). */
  amount?: string;
}

export function ChatBubble({ text, time, mine, amount }: ChatBubbleProps) {
  const { colors } = useTheme();
  const isPay = amount !== undefined;
  const bg = isPay ? colors.surface1 : mine ? colors.ink : colors.surface1;
  const fg = isPay ? colors.ink : mine ? colors.inkInverse : colors.ink;
  return (
    <View
      accessible
      accessibilityLabel={`${mine ? 'Tú' : 'Mensaje'}: ${amount ? `${amount}. ` : ''}${text ?? ''}, ${time}`}
      style={{
        maxWidth: '78%',
        alignSelf: mine ? 'flex-end' : 'flex-start',
        paddingVertical: space[2],
        paddingHorizontal: space[3],
        borderRadius: radius.lg,
        backgroundColor: bg,
        borderWidth: isPay ? 1 : 0,
        borderColor: colors.borderStrong,
        gap: 2,
      }}
    >
      {isPay ? (
        <Text variant="titleLg" style={{ fontVariant: ['tabular-nums'], color: fg }}>
          {amount}
        </Text>
      ) : null}
      {text ? (
        <Text variant="body" style={{ color: fg }}>
          {text}
        </Text>
      ) : null}
      <Text variant="caption" align="right" style={{ color: fg, opacity: 0.72, fontSize: 11.5 }}>
        {time}
      </Text>
    </View>
  );
}

/** Aviso de cifrado de extremo a extremo al principio de cada chat (MSG-01). */
export function E2eNotice({ label = 'Cifrado de extremo a extremo' }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        alignSelf: 'center',
        flexDirection: 'row',
        gap: space[1],
        alignItems: 'center',
        paddingVertical: space[1],
        paddingHorizontal: space[3],
        borderRadius: radius.full,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name="candado" size={16} tone="inkMuted" />
      <Text variant="caption" tone="inkMuted">
        {label}
      </Text>
    </View>
  );
}
