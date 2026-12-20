import { Button, Text, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '@lumen/ui';
import { useIsDesktop } from '@/shell/useLayout';

/**
 * Bienvenida (diseño «Main» de PANTALLAS.md). Mientras no exista el registro (fase 1),
 * los dos botones entran en la app de prueba.
 */
export default function Welcome() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  const enter = () => router.replace('/inicio');
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.surface0,
        paddingTop: insets.top,
        paddingBottom: insets.bottom + space[4],
        alignItems: 'center',
      }}
    >
      <View
        style={{
          flex: 1,
          width: '100%',
          maxWidth: desktop ? 440 : undefined,
          paddingHorizontal: space[5],
        }}
      >
        <View style={{ flex: 1, justifyContent: 'center', gap: space[4] }}>
          <Logo height={44} />
          <Text variant="displayXl">{t('app.tagline')}</Text>
          <Text tone="inkMuted">{t('app.pitch')}</Text>
        </View>
        <View style={{ gap: space[3] }}>
          <Button label={t('welcome.createAccount')} block onPress={enter} />
          <Button label={t('welcome.haveAccount')} variant="secondary" block onPress={enter} />
          <Text variant="caption" tone="inkMuted" align="center">
            {t('app.adultsOnly')}
          </Text>
        </View>
      </View>
    </View>
  );
}
