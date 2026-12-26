import { Button, EmptyState, space, useTheme } from '@lumen/ui';
import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Component, useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import { useOutdated } from '@/api/client';
import { i18n } from './i18n';

/** Un mensaje a pantalla completa y cómo seguir. No usa ningún proveedor: puede faltar. */
function FullScreenNotice({
  title,
  text,
  retry,
}: {
  title: string;
  text: string;
  retry: () => unknown;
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
        action={<Button label={i18n.t('common.retry')} onPress={() => void retry()} />}
      />
    </View>
  );
}

/** Lo que se ve si una pantalla falla al pintarse, en vez de la app en blanco. */
export const CrashScreen = ({ retry }: ErrorBoundaryProps) => (
  <FullScreenNotice
    title={i18n.t('errors.crashTitle')}
    text={i18n.t('errors.crashText')}
    retry={retry}
  />
);

/** El servidor ya no entiende a esta versión: la sesión y los chats siguen en el móvil. */
export const OutdatedScreen = () => (
  <FullScreenNotice
    title={i18n.t('errors.outdatedTitle')}
    text={i18n.t('errors.outdatedText')}
    retry={() => useOutdated.setState({ outdated: false })}
  />
);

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
