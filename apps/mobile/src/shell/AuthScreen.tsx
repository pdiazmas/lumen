import { Logo, Text, space, useTheme } from '@lumen/ui';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from './BackButton';
import { Screen, ScreenHeader } from './Screen';
import { StepDots } from './StepDots';
import { useIsDesktop } from './useLayout';

interface AuthScreenProps {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Sin botón de volver (pantalla de entrada). */
  root?: boolean;
  /** Paso del alta, para enseñar el indicador de pasos arriba. */
  step?: { current: number; total: number };
  testID?: string;
}

/**
 * Pantallas de acceso. En móvil, cabecera con volver y acciones al pie; en ordenador, columna
 * centrada con el logotipo (diseños m-nuc-* y d-nuc-* de PANTALLAS.md).
 */
export function AuthScreen({ title, children, footer, root, step, testID }: AuthScreenProps) {
  const desktop = useIsDesktop();
  const content = (
    <>
      {step ? <StepDots current={step.current} total={step.total} /> : null}
      {children}
    </>
  );
  if (!desktop) {
    return (
      <Screen
        testID={testID}
        header={<ScreenHeader title={title} leading={root ? undefined : <BackButton />} />}
        footer={footer}
      >
        {content}
      </Screen>
    );
  }
  return (
    <DesktopAuth title={title} footer={footer} testID={testID}>
      {content}
    </DesktopAuth>
  );
}

function DesktopAuth({ title, children, footer, testID }: Omit<AuthScreenProps, 'root' | 'step'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        backgroundColor: colors.surface0,
        padding: space[8],
        paddingTop: insets.top + space[8],
        paddingBottom: insets.bottom + space[8],
      }}
    >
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
