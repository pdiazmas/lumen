import { Button, EmptyState, space, useTheme } from '@lumen/ui';
import { router, useCanGoBack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Component, useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import { reportCrash } from '@/analytics/crashes';
import { useOutdated } from '@/api/client';
import { i18n } from './i18n';
import { ReselectScope } from './reselect';
import { BetweenMenus } from './TopBar';

/** Un mensaje a pantalla completa y cómo seguir. No usa ningún proveedor: puede faltar. */
function FullScreenNotice({
  title,
  text,
  retry,
  leave,
}: {
  title: string;
  text: string;
  retry: () => unknown;
  /** Otra salida, si reintentar no lo arregla. */
  leave?: () => void;
}) {
  const { colors } = useTheme();
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        padding: space[5],
        backgroundColor: colors.surface0,
      }}
    >
      <EmptyState
        icon="alerta"
        title={title}
        text={text}
        action={
          <View style={{ gap: space[2] }}>
            <Button label={i18n.t('common.retry')} centered onPress={() => void retry()} />
            {leave ? (
              <Button label={i18n.t('common.back')} variant="ghost" centered onPress={leave} />
            ) : null}
          </View>
        }
      />
    </View>
  );
}

/** Lo que se ve si una pantalla falla al pintarse, en vez de la app en blanco. */
export function CrashScreen({
  retry,
  leave,
  error,
}: {
  retry: () => unknown;
  leave?: () => void;
  /** Lo que ha fallado, si nadie lo ha apuntado ya. */
  error?: Error;
}) {
  useEffect(() => {
    if (error) reportCrash(error);
  }, [error]);
  return (
    <FullScreenNotice
      title={i18n.t('errors.crashTitle')}
      text={i18n.t('errors.crashText')}
      retry={retry}
      leave={leave}
    />
  );
}

/** El servidor ya no entiende a esta versión: la sesión y los chats siguen en el móvil. */
export const OutdatedScreen = () => (
  <FullScreenNotice
    title={i18n.t('errors.outdatedTitle')}
    text={i18n.t('errors.outdatedText')}
    retry={() => useOutdated.setState({ outdated: false })}
  />
);

interface BoundaryProps {
  children: ReactNode;
  /** Qué parte es, para saber dónde falló. */
  name?: string;
  /** Qué se ve en su lugar si falla al pintarse. */
  fallback?: (retry: () => void) => ReactNode;
  /** Al cambiar (se ha vuelto a cargar), lo que falló se vuelve a intentar. */
  resetKey?: unknown;
}

/**
 * Encierra el fallo de una parte de la app para que lo demás siga. Sin `fallback` (una tarjeta de
 * Inicio) simplemente no sale.
 */
export class Boundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    reportCrash(error, this.props.name);
  }

  override componentDidUpdate(before: BoundaryProps) {
    if (this.state.failed && before.resetKey !== this.props.resetKey) this.retry();
  }

  private readonly retry = () => this.setState({ failed: false });

  override render() {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback?.(this.retry) ?? null;
  }
}

/** Cada pantalla de la pila con su propio límite: si una falla, quedan la barra y las de debajo. */
export function ScreenBoundary({
  route,
  children,
}: {
  route: { name: string };
  children: ReactNode;
}) {
  // El hook y no `router.canGoBack()`: preguntado al pintar, aún no cuenta la pantalla recién abierta.
  const canGoBack = useCanGoBack();
  return (
    <BetweenMenus route={route}>
      <Boundary
        name={route.name}
        fallback={(retry) => (
          <CrashScreen retry={retry} leave={canGoBack ? () => router.back() : undefined} />
        )}
      >
        <ReselectScope>{children}</ReselectScope>
      </Boundary>
    </BetweenMenus>
  );
}
