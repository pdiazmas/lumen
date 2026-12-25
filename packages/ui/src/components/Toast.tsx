import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space } from '../tokens';
import { useAnnouncement } from './StatusText';
import { Text } from './Text';

/** Aviso breve en tinta invertida, con acción opcional (deshacer). */
export function Toast({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  useAnnouncement(message);
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        paddingVertical: space[3],
        paddingHorizontal: space[4],
        borderRadius: radius.md,
        backgroundColor: colors.ink,
      }}
    >
      <Text
        variant="label"
        style={{ flex: 1, color: colors.inkInverse, fontFamily: 'Geist_500Medium' }}
      >
        {message}
      </Text>
      {actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onAction}
          style={{ minHeight: size.touch, justifyContent: 'center' }}
        >
          <Text
            variant="label"
            style={{ color: colors.inkInverse, textDecorationLine: 'underline', fontSize: 14 }}
          >
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
