// Antes que nada que cifre: el generador de números aleatorios seguro en Hermes.
import '@/shell/secureRandom';
// Enseguida: marca el inicio de la carga para medir el arranque (NFR-04).
import { sendPendingCrash, watchCrashes } from '@/analytics/crashes';
import { reportStartup } from '@/analytics/startup';
// Un import por peso: el índice del paquete arrastraría al binario los 36 archivos de Geist (NFR-17).
import { Geist_400Regular } from '@expo-google-fonts/geist/400Regular';
import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium';
import { Geist_600SemiBold } from '@expo-google-fonts/geist/600SemiBold';
import { Geist_700Bold } from '@expo-google-fonts/geist/700Bold';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono/500Medium';
// La letra de Social (diseño de Órbita).
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import {
  SheetCoverContext,
  SheetInsetContext,
  ThemeProvider,
  UiLabelsProvider,
  useTheme,
} from '@lumen/ui';
import { useFonts } from 'expo-font';
import { Stack, usePathname, type ErrorBoundaryProps } from 'expo-router';
import { enableAppSwitcherProtectionAsync } from 'expo-screen-capture';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOutdated } from '@/api/client';
import { accountApi } from '@/api/identity';
import { useRetryWhile } from '@/api/useRetryWhile';
import { acceptPendingInvite, usePendingInvite } from '@/features/plus/pendingInvite';
import { CrashScreen, OutdatedScreen } from '@/shell/CrashScreen';
import { i18n } from '@/shell/i18n';
import '@/state/leaveNoTrace';
import { restorePreferences, usePreferences } from '@/state/preferences';
import { pressWithKeyboard } from '@/shell/webKeyboard';
import { useSession } from '@/state/session';
import { followSystemAccessibility, useAccessibility } from '@/state/systemAccessibility';

void SplashScreen.preventAutoHideAsync();
// En la vista de apps de iOS, LUMEN sale borroso: ni chats ni perfiles a la vista (SEC-05).
if (Platform.OS === 'ios') void enableAppSwitcherProtectionAsync().catch(() => undefined);

/** Los componentes de @lumen/ui no llevan textos: lo que dicen al lector de pantalla va en el idioma de la app. */
function Labelled({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const labels = useMemo(
    () => ({
      verified: t('kyc.verified').toLowerCase(),
      checked: t('common.checked'),
      unchecked: t('common.unchecked'),
      tab: (position: number, total: number) => t('common.tab', { position, total }),
      close: t('common.close'),
    }),
    [t],
  );
  return <UiLabelsProvider labels={labels}>{children}</UiLabelsProvider>;
}

function Themed() {
  const { name, colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const outdated = useOutdated((s) => s.outdated);
  const inCall = usePathname().startsWith('/llamada/');
  if (outdated) return <OutdatedScreen />;
  return (
    // Las hojas suman el margen de la barra de inicio para que sus botones no queden debajo.
    <SheetInsetContext.Provider value={insets.bottom}>
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
      <SheetCoverContext.Provider value={inCall}>
        <Stack
          screenOptions={{
            headerShown: false,
            statusBarStyle: name === 'dark' ? 'light' : 'dark',
            contentStyle: { backgroundColor: colors.surface0 },
            animation: reduceMotion ? 'none' : 'default',
          }}
        />
      </SheetCoverContext.Provider>
    </SheetInsetContext.Provider>
  );
}

/** Si algo falla al pintarse por encima de los pilares, se dice y se puede repetir. */
export const ErrorBoundary = (props: ErrorBoundaryProps) => <CrashScreen {...props} />;

export default function RootLayout() {
  const [loaded, fontError] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    GeistMono_500Medium,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    SpaceGrotesk_700Bold,
  });
  const theme = usePreferences((s) => s.theme);
  const systemTextSize = usePreferences((s) => s.systemTextSize);
  const { highContrast, boldText, reduceMotion } = useAccessibility();

  const sessionStatus = useSession((s) => s.status);
  const accountFresh = useSession((s) => s.accountFresh);

  useEffect(() => {
    watchCrashes();
    void useSession.getState().restore();
    void restorePreferences();
    return followSystemAccessibility();
  }, []);
  useEffect(() => {
    if (sessionStatus === 'signedIn') void sendPendingCrash();
  }, [sessionStatus]);
  useEffect(pressWithKeyboard, []);
  // Una cuenta restaurada del móvil vale para abrir, pero se pide la del servidor igualmente.
  const needsAccount = sessionStatus === 'signedIn' && !accountFresh;
  const loadAccount = useCallback(
    () =>
      accountApi
        .me()
        .then(useSession.getState().setAccount)
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    if (needsAccount) void loadAccount();
  }, [needsAccount, loadAccount]);
  // Abierta sin conexión, la cuenta se vuelve a pedir sola hasta que llega.
  useRetryWhile(needsAccount, loadAccount);
  const invited = usePendingInvite((s) => s.code !== null) && sessionStatus === 'signedIn';
  useEffect(() => {
    if (invited) void acceptPendingInvite();
  }, [invited]);
  // Sin conexión, la invitación no se pierde: se repite hasta que el servidor contesta.
  useRetryWhile(invited, acceptPendingInvite);
  // En la web se pinta ya con la fuente del sistema y Geist entra al cargar (NFR-20); en el móvil
  // la pantalla de inicio la tapa y se espera a la fuente para no ver el cambio. Si una letra no
  // carga, se sigue con la del sistema en vez de no pasar nunca de esa pantalla.
  const ready =
    (loaded || fontError !== null || Platform.OS === 'web') && sessionStatus !== 'loading';
  useEffect(() => {
    if (!ready) return;
    void SplashScreen.hideAsync();
    reportStartup();
  }, [ready]);

  if (!ready) return null;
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
          <Labelled>
            <Themed />
          </Labelled>
        </ThemeProvider>
      </I18nextProvider>
    </SafeAreaProvider>
  );
}
