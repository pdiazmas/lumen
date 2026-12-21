import { Logo, Text, space, useTheme } from '@lumen/ui';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { BackButton } from './BackButton';
import { Screen, ScreenHeader } from './Screen';
import { useIsDesktop } from './useLayout';

interface AuthScreenProps {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Sin botón de volver (pantalla de entrada). */
  root?: boolean;
  testID?: string;
}

/**
 * Pantallas de acceso. En móvil, cabecera con volver y acciones al pie; en ordenador, columna
 * centrada con el logotipo (diseños m-nuc-* y d-nuc-* de PANTALLAS.md).
 */
export function AuthScreen({ title, children, footer, root, testID }: AuthScreenProps) {
  const desktop = useIsDesktop();
  if (!desktop) {
    return (
      <Screen
        testID={testID}
        header={<ScreenHeader title={title} leading={root ? undefined : <BackButton />} />}
        footer={footer}
      >
        {children}
      </Screen>
    );
  }
  return (
    <DesktopAuth title={title} footer={footer} testID={testID}>
      {children}
    </DesktopAuth>
  );
}

function DesktopAuth({ title, children, footer, testID }: Omit<AuthScreenProps, 'root'>) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: colors.surface0, padding: space[8] }}>
      <Logo height={28} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        <View style={{ width: '100%', maxWidth: 400, gap: space[5] }}>
          <Text variant="titleLg" accessibilityRole="header">
            {title}
          </Text>
          {children}
          {footer ? <View style={{ gap: space[3], marginTop: space[4] }}>{footer}</View> : null}
        </View>
      </ScrollView>
    </View>
  );
}
