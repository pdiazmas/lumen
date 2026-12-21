import { Text, useTheme, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardVisible } from './useKeyboardVisible';
import { useRevealFocusedInput } from './useRevealFocusedInput';
import { useIsDesktop } from './useLayout';

/** Alto mínimo de la cabecera de cualquier pantalla. */
export const HEADER_MIN_HEIGHT = 56;

/** Cabecera de pantalla (lx-top). big = cabecera de inicio y de pilar con título grande. */
export function ScreenHeader({
  title,
  big,
  leading,
  actions,
}: {
  title: string;
  big?: boolean;
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  const desktop = useIsDesktop();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[1],
        minHeight: HEADER_MIN_HEIGHT,
        paddingHorizontal: desktop ? space[8] : space[5],
        paddingVertical: space[2],
      }}
    >
      {leading}
      <Text
        variant={big ? 'titleLg' : 'titleMd'}
        // Sin título no hay encabezado que leer: el hueco solo empuja las acciones a la derecha.
        accessibilityRole={title ? 'header' : undefined}
        accessible={!!title}
        style={{ flex: 1 }}
        numberOfLines={big ? 1 : 2}
        // El título grande ya es grande: con el texto al máximo crece menos para caber.
        maxFontSizeMultiplier={big ? 1.3 : undefined}
      >
        {title}
      </Text>
      {actions}
    </View>
  );
}

/** Margen para dar por hecho que se está al final de la lista. */
const END_SLACK = 48;

/** Pantalla con cabecera fija y cuerpo desplazable. En ordenador, columna de 640 px y panel lateral opcional. */
export function Screen({
  header,
  children,
  aside,
  footer,
  followEnd,
  testID,
}: {
  header?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
  /** Acciones fijas al pie (lx-foot), fuera de la zona desplazable. */
  footer?: ReactNode;
  /** Chats: empieza abajo y baja con lo nuevo mientras se esté al final. */
  followEnd?: boolean;
  testID?: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Con el cuerpo desplazado, una línea separa la cabecera: las filas no parecen cortadas.
  const [scrolled, setScrolled] = useState(false);
  const reveal = useRevealFocusedInput(scroll);
  const atEnd = useRef(true);
  // Si hay contenido debajo del pie, la barra de desplazamiento lo indica al entrar.
  useEffect(() => {
    const timer = setTimeout(() => scroll.current?.flashScrollIndicators(), 400);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View
      testID={testID}
      style={{ flex: 1, backgroundColor: colors.surface0, paddingTop: desktop ? 0 : insets.top }}
    >
      {/* Tocar la cabecera cierra el teclado (el numérico no tiene tecla para cerrarlo). */}
      <View
        onStartShouldSetResponder={() => true}
        onResponderRelease={Keyboard.dismiss}
        style={{
          borderBottomWidth: 1,
          borderBottomColor: scrolled && header ? colors.border : 'transparent',
        }}
      >
        {header}
      </View>
      {/* El teclado empuja el cuerpo y el pie hacia arriba (no tapa campos ni botones), y el primer
          toque en un botón con el teclado abierto ya pulsa el botón. */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            ref={scroll}
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            // En iOS, arrastrar desplaza el formulario y el teclado baja solo si se arrastra hasta él.
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            scrollEventThrottle={32}
            // Si el pie crece (campo de texto de varias líneas), la lista se acorta: sigue al final.
            onLayout={() => {
              if (followEnd && atEnd.current) scroll.current?.scrollToEnd({ animated: false });
            }}
            onContentSizeChange={(_w, h) => {
              reveal.onContentHeight(h);
              if (followEnd && atEnd.current) scroll.current?.scrollToEnd({ animated: false });
            }}
            onScroll={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
              reveal.onScrollY(contentOffset.y);
              atEnd.current =
                contentOffset.y + layoutMeasurement.height >= contentSize.height - END_SLACK;
              const now = e.nativeEvent.contentOffset.y > 0;
              if (now !== scrolled) setScrolled(now);
            }}
            contentContainerStyle={{
              paddingHorizontal: desktop ? space[8] : space[5],
              paddingVertical: space[4],
              gap: space[6],
              maxWidth: desktop ? 640 + 2 * space[8] : undefined,
              width: '100%',
            }}
          >
            {children}
          </ScrollView>
          {desktop && aside ? (
            <View
              accessibilityLabel={t('common.details')}
              style={{
                width: 360,
                borderLeftWidth: 1,
                borderLeftColor: colors.border,
                padding: space[6],
                gap: space[4],
              }}
            >
              {aside}
            </View>
          ) : null}
        </View>
        {footer ? <ScreenFooter>{footer}</ScreenFooter> : null}
      </KeyboardAvoidingView>
    </View>
  );
}

/** Pie con las acciones principales, respetando la zona segura inferior. */
export function ScreenFooter({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardVisible();
  return (
    <View
      style={{
        gap: space[3],
        paddingHorizontal: desktop ? space[8] : space[5],
        paddingTop: space[3],
        paddingBottom: (keyboard ? 0 : insets.bottom) + space[3],
        // Separador de 1 px: deja claro que lo de encima sigue y se puede desplazar.
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.surface0,
        maxWidth: desktop ? 640 + 2 * space[8] : undefined,
        width: '100%',
      }}
    >
      {children}
    </View>
  );
}
