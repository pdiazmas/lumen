import { space, useTheme } from '@lumen/ui';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsDesktop } from './useLayout';

/** Pantalla de presentación: contenido centrado y acciones al pie (Bienvenida, Entrar). */
export function HeroScreen({
  children,
  actions,
  leading,
}: {
  children: ReactNode;
  actions: ReactNode;
  /** Arriba a la izquierda, p. ej. el botón de volver. */
  leading?: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        backgroundColor: colors.surface0,
        paddingTop: insets.top,
        paddingBottom: insets.bottom + space[4],
      }}
    >
      {leading ? (
        <View
          style={{
            alignSelf: 'stretch',
            paddingHorizontal: space[3],
            minHeight: 56,
            justifyContent: 'center',
          }}
        >
          {leading}
        </View>
      ) : null}
      <View
        style={{
          flex: 1,
          width: '100%',
          maxWidth: desktop ? 440 : undefined,
          paddingHorizontal: space[5],
        }}
      >
        {/* Con la letra al máximo en un móvil pequeño, el texto se desplaza en vez de cortarse. */}
        <ScrollView
          style={{ flex: 1 }}
          bounces={false}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: space[4] }}
        >
          {children}
        </ScrollView>
        <View style={{ gap: space[3], paddingTop: space[4] }}>{actions}</View>
      </View>
    </View>
  );
}
