import { Icon, Text, space, useTheme } from '@lumen/ui';
import { router, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCall } from '@/calls/useCall';

/** Con una llamada en marcha y otra pantalla delante, una franja arriba lleva de vuelta a ella. */
export function CallBar() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { call } = useCall();
  const onCallScreen = usePathname().startsWith('/llamada/');
  if (!call || onCallScreen) return null;
  const ringing = call.phase === 'ringing';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('calls.inProgress')}. ${t('calls.back')}`}
      onPress={() => router.push(ringing ? '/llamada/entrante' : '/llamada/actual')}
      style={{ backgroundColor: colors.ink, paddingTop: insets.top }}
    >
      <View
        style={{
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space[2],
          paddingHorizontal: space[4],
        }}
      >
        <Icon name={call.video ? 'video' : 'telefono'} color={colors.surface0} size={18} />
        <Text variant="bodySm" tone="surface0">
          {t('calls.inProgress')} · {t('calls.back')}
        </Text>
      </View>
    </Pressable>
  );
}
