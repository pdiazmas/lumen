import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
  useFonts,
} from '@expo-google-fonts/geist';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono';
import { ThemeProvider, useTheme } from '@lumen/ui';
import { Stack } from 'expo-router';
import { enableAppSwitcherProtectionAsync } from 'expo-screen-capture';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { accountApi } from '@/api/identity';
import { acceptPendingInvite } from '@/features/plus/invite';
import { i18n } from '@/shell/i18n';
import { usePreferences } from '@/state/preferences';
import { useSession } from '@/state/session';

void SplashScreen.preventAutoHideAsync();
// En la vista de apps de iOS, LUMEN sale borroso: ni chats ni perfiles a la vista (SEC-05).
if (Platform.OS === 'ios') void enableAppSwitcherProtectionAsync().catch(() => undefined);

function Themed() {
  const { name, colors, reduceMotion } = useTheme();
  return (
    <>
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface0 },
          animation: reduceMotion ? 'none' : 'default',
        }}
      />
    </>
  );
}

export default function RootLayout() {
  const [loaded] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    GeistMono_500Medium,
  });
  const theme = usePreferences((s) => s.theme);
  const systemTextSize = usePreferences((s) => s.systemTextSize);
  const { highContrast, boldText, reduceMotion } = usePreferences((s) => s.accessibility);

  const sessionStatus = useSession((s) => s.status);
  const hasAccount = useSession((s) => s.account !== null);

  useEffect(() => {
    void useSession.getState().restore();
  }, []);
  useEffect(() => {
    if (sessionStatus === 'signedIn' && !hasAccount)
      accountApi
        .me()
        .then(useSession.getState().setAccount)
        .catch(() => undefined);
  }, [sessionStatus, hasAccount]);
  useEffect(() => {
    if (sessionStatus === 'signedIn') void acceptPendingInvite();
  }, [sessionStatus]);
  useEffect(() => {
    if (loaded && sessionStatus !== 'loading') void SplashScreen.hideAsync();
  }, [loaded, sessionStatus]);

  if (!loaded || sessionStatus === 'loading') return null;
  return (
    <SafeAreaProvider>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider
          preference={theme}
          allowFontScaling={systemTextSize}
          highContrast={highContrast}
          boldText={boldText}
          reduceMotion={reduceMotion}
        >
          <Themed />
        </ThemeProvider>
      </I18nextProvider>
    </SafeAreaProvider>
  );
}
