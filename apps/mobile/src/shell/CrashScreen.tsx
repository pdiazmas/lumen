import { Button, EmptyState, space, useTheme } from '@lumen/ui';
import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Component, useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import { i18n } from './i18n';

/**
 * Lo que se ve si una pantalla falla al pintarse: un mensaje y cómo seguir, en vez de la
 * app en blanco. No usa ningún proveedor, porque el fallo puede estar por encima de ellos.
 */
export function CrashScreen({ retry }: ErrorBoundaryProps) {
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
        title={i18n.t('errors.crashTitle')}
        text={i18n.t('errors.crashText')}
        action={<Button label={i18n.t('common.retry')} onPress={() => void retry()} />}
      />
    </View>
  );
}

/** Una parte prescindible de una pantalla (una tarjeta de Inicio): si falla, no sale y lo demás sigue. */
export class Optional extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
