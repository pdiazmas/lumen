import { Button, Text, displayFont, size, useTheme, space } from '@lumen/ui';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  TextInput,
  View,
  findNodeHandle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LoadError } from './LoadError';
import { useKeyboardVisible } from './useKeyboardVisible';
import { useRevealFocusedInput } from './useRevealFocusedInput';
import { useIsDesktop } from './useLayout';
import { BackButton } from './BackButton';
import { chromeScrollTracker, collapsing } from './chrome';
import { useSectionPage } from './SectionContext';
import { Wordmark } from './Wordmark';
import { useIsSectionRoot, useOpenedFromElsewhere } from './useIsSectionRoot';

/** Alto mínimo de la cabecera de cualquier pantalla. */
export const HEADER_MIN_HEIGHT = 60;

/** Alto de la cabecera con el diseño de Órbita (Social). */
const SKIN_HEADER_HEIGHT = 52;

/** Margen lateral del contenido de cualquier pantalla: todo se alinea a esta línea. */
export function useScreenMargin() {
  const { skin } = useTheme();
  const desktop = useIsDesktop();
  if (desktop) return space[8];
  // Social (diseño de Órbita) alinea todo a 16 px.
  return skin ? space[4] : space[5];
}

/** Tamaño del dibujo de un icono dentro de su botón de 44 px. */
const ICON_GLYPH = 24;
/**
 * Lo que un botón de icono se sale del margen para que su dibujo, y no su zona de toque, quede en
 * la línea del contenido.
 */
export const ICON_HANG = (size.touch - ICON_GLYPH) / 2;

/** Los botones con texto ya llegan hasta su borde: solo los de icono se alinean por el dibujo. */
function hang(node: ReactNode): number {
  return isValidElement(node) && node.type === Button ? 0 : -ICON_HANG;
}

/**
 * Cabecera de pantalla (lx-top). Solo hay dos: la de sección (portada de un pilar o pestaña de su
 * barra), con título grande y sin flecha porque se sale por la barra, y la de detalle, con flecha
 * y título mediano. `big` fuerza el título grande en una portada que no está en ninguna barra.
 */
export function ScreenHeader({
  title,
  brand,
  big,
  leading,
  rootLeading,
  actions,
  plain,
}: {
  title: string;
  /** Inicio: la marca ocupa el sitio del título. */
  brand?: ReactNode;
  big?: boolean;
  leading?: ReactNode;
  /** Lo que va antes de la marca en una portada (la vuelta a LUMEN desde Social). */
  rootLeading?: ReactNode;
  actions?: ReactNode;
  /** Sin línea debajo (perfil de Social). */
  plain?: boolean;
}) {
  const margin = useScreenMargin();
  const root = useIsSectionRoot();
  const visiting = useOpenedFromElsewhere();
  const large = big || root;
  const lead = root ? visiting ? <BackButton /> : (rootLeading ?? null) : leading;
  const { colors, skin } = useTheme();
  if (skin) {
    // Cabecera de Órbita: 52 px, línea fina debajo, iconos pegados al borde y título de 18 px.
    const inset = { flex: 1, paddingLeft: lead ? 2 : space[3] };
    return (
      <View
        style={{
          height: SKIN_HEADER_HEIGHT,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: space[1],
          gap: 2,
          borderBottomWidth: plain ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        }}
      >
        {lead}
        {brand ? (
          <View style={inset}>{brand}</View>
        ) : large && title ? (
          <Wordmark title={title} style={inset} />
        ) : (
          <Text
            variant="titleSm"
            accessibilityRole={title ? 'header' : undefined}
            accessible={!!title}
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={[inset, { fontFamily: displayFont, fontSize: 18, lineHeight: 24 }]}
          >
            {title}
          </Text>
        )}
        {actions ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>{actions}</View>
        ) : null}
      </View>
    );
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[1],
        minHeight: HEADER_MIN_HEIGHT,
        paddingHorizontal: margin,
        paddingVertical: space[2],
      }}
    >
      {lead ? <View style={{ marginLeft: hang(lead) }}>{lead}</View> : null}
      {brand ? (
        <View style={{ flex: 1 }}>{brand}</View>
      ) : large && title ? (
        <Wordmark title={title} style={{ flex: 1 }} />
      ) : (
        <Text
          variant={large ? 'titleLg' : 'titleMd'}
          // Sin título no hay encabezado que leer: el hueco solo empuja las acciones a la derecha.
          accessibilityRole={title ? 'header' : undefined}
          accessible={!!title}
          // Todos los títulos de página van en la letra de titulares.
          style={{ flex: 1, fontFamily: displayFont }}
          numberOfLines={large ? 1 : 2}
          // Con el texto al máximo el título crece menos y, si aun así no cabe, encoge antes que
          // partir una palabra por la mitad.
          maxFontSizeMultiplier={large ? 1.3 : 1.6}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {title}
        </Text>
      )}
      {actions ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: hang(actions) }}>
          {actions}
        </View>
      ) : null}
    </View>
  );
}

/** Margen para dar por hecho que se está al final de la lista. */
const END_SLACK = 48;
/** Hueco que se deja entre el campo enfocado y el teclado: cabe el pie con su botón. */
const FOCUS_MARGIN = 120;
/** Rebote hacia abajo, con el cuerpo arriba del todo, que cuenta como gesto de cerrar. */
const PULL_DOWN = 70;
/** Rebote más allá del final que vuelve a contar como «seguir bajando». */
const END_PULL = 40;

type EndHandler = (() => void) | null;
const EndContext = createContext<RefObject<EndHandler> | null>(null);

/**
 * Lo que pasa al bajar hasta el final de la pantalla (Inicio abre el feed a pantalla completa).
 * Solo salta una vez por bajada: para repetirlo hay que subir y volver a bajar.
 */
export function useOnScreenEnd(handler: EndHandler) {
  const end = useContext(EndContext);
  useEffect(() => {
    if (!end) return undefined;
    end.current = handler;
    return () => {
      end.current = null;
    };
  }, [end, handler]);
}

const PullContext = createContext<RefObject<EndHandler> | null>(null);

/**
 * Lo que pasa al tirar más allá del final de la pantalla, ya con todo a la vista (Inicio abre el
 * feed a pantalla completa). A diferencia de `useOnScreenEnd`, llegar al final no basta: hace falta
 * un gesto más, para que no salte sin querer.
 */
export function useOnScreenPull(handler: EndHandler) {
  const pull = useContext(PullContext);
  useEffect(() => {
    if (!pull) return undefined;
    pull.current = handler;
    return () => {
      pull.current = null;
    };
  }, [pull, handler]);
}

/** Pantalla con cabecera fija y cuerpo desplazable. En ordenador, columna de 640 px y panel lateral opcional. */
export function Screen({
  header,
  children,
  aside,
  footer,
  followEnd,
  onRefresh,
  failed,
  resetKey,
  onPullDown,
  tight,
  testID,
}: {
  header?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
  /** Acciones fijas al pie (lx-foot), fuera de la zona desplazable. */
  footer?: ReactNode;
  /** Chats: empieza abajo y baja con lo nuevo mientras se esté al final. */
  followEnd?: boolean;
  /** Tirar hacia abajo para recargar. */
  onRefresh?: () => Promise<unknown>;
  /** La carga ha fallado y no hay nada que enseñar: se dice y se ofrece reintentar con `onRefresh`. */
  failed?: boolean;
  /** Al cambiar (otro perfil en la misma pantalla), el cuerpo vuelve arriba. */
  resetKey?: string;
  /** Arrastrar hacia abajo desde arriba del todo (cerrar unas historias). */
  onPullDown?: () => void;
  /** Sin aire entre bloques ni arriba: cada bloque trae el suyo (feed de borde a borde). */
  tight?: boolean;
  testID?: string;
}) {
  const { t } = useTranslation();
  const { colors, skin } = useTheme();
  const desktop = useIsDesktop();
  // Dentro del paginador de secciones, el margen de arriba ya lo ha puesto él.
  const paged = useSectionPage() !== null;
  const margin = useScreenMargin();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Con el cuerpo desplazado, una línea separa la cabecera: las filas no parecen cortadas.
  const [scrolled, setScrolled] = useState(false);
  const reveal = useRevealFocusedInput(scroll);
  const [track] = useState(chromeScrollTracker);
  const [headerHeight, setHeaderHeight] = useState(0);
  const atEnd = useRef(true);
  // Al salir el teclado, el campo que se está escribiendo sube a la vista: el pie y el teclado
  // dejan poco hueco y un campo largo podía quedar a medias detrás del pie.
  useEffect(() => {
    if (followEnd) return;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      const input = TextInput.State.currentlyFocusedInput();
      const node = input ? findNodeHandle(input) : null;
      if (node) {
        scroll.current?.scrollResponderScrollNativeHandleToKeyboard(node, FOCUS_MARGIN, true);
      }
    });
    return () => shown.remove();
  }, [followEnd]);
  const onEnd = useRef<EndHandler>(null);
  const endFired = useRef(false);
  const onPull = useRef<EndHandler>(null);
  /** El gesto empezó ya en el final: en Android, que no rebota, eso es «tirar más allá». */
  const dragFromEnd = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [resetKey]);
  const refresh = () => {
    setRefreshing(true);
    void onRefresh?.()
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  };
  // Si hay contenido debajo del pie, la barra de desplazamiento lo indica al entrar.
  useEffect(() => {
    const timer = setTimeout(() => scroll.current?.flashScrollIndicators(), 400);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        backgroundColor: colors.surface0,
        paddingTop: desktop || paged ? 0 : insets.top,
      }}
    >
      {/* Tocar la cabecera cierra el teclado (el numérico no tiene tecla para cerrarlo). */}
      <View
        onStartShouldSetResponder={() => true}
        onResponderRelease={Keyboard.dismiss}
        style={{
          // La cabecera de Órbita ya trae su línea.
          borderBottomWidth: skin ? 0 : 1,
          borderBottomColor: scrolled && header ? colors.border : 'transparent',
        }}
      >
        {paged && header ? (
          // En una sección, el título se pliega con los menús al bajar.
          <Animated.View style={headerHeight ? collapsing(headerHeight) : undefined}>
            <View
              onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
              style={headerHeight ? { position: 'absolute', left: 0, right: 0, top: 0 } : undefined}
            >
              {header}
            </View>
          </Animated.View>
        ) : (
          header
        )}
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
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={refresh}
                  tintColor={colors.inkMuted}
                />
              ) : undefined
            }
            // Si el pie crece (campo de texto de varias líneas), la lista se acorta: sigue al final.
            onLayout={() => {
              if (followEnd && atEnd.current) scroll.current?.scrollToEnd({ animated: false });
            }}
            onContentSizeChange={(_w, h) => {
              reveal.onContentHeight(h);
              if (followEnd && atEnd.current) scroll.current?.scrollToEnd({ animated: false });
            }}
            onScrollBeginDrag={() => {
              dragFromEnd.current = atEnd.current;
            }}
            onScrollEndDrag={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
              if (onPullDown && contentOffset.y < -PULL_DOWN) onPullDown();
              // Ya abajo del todo (al volver), tirar otra vez hacia arriba repite lo del final.
              const beyond = contentOffset.y + layoutMeasurement.height - contentSize.height;
              if (beyond > END_PULL && endFired.current) onEnd.current?.();
              const pulled =
                Platform.OS === 'ios' ? beyond > END_PULL : dragFromEnd.current && beyond >= 0;
              if (pulled && contentOffset.y > 0) onPull.current?.();
            }}
            onScroll={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
              reveal.onScrollY(contentOffset.y);
              if (!followEnd) track(contentOffset.y, layoutMeasurement.height, contentSize.height);
              atEnd.current =
                contentOffset.y + layoutMeasurement.height >= contentSize.height - END_SLACK;
              if (!atEnd.current) endFired.current = false;
              else if (contentOffset.y > 0 && onEnd.current && !endFired.current) {
                endFired.current = true;
                onEnd.current();
              }
              const now = e.nativeEvent.contentOffset.y > 0;
              if (now !== scrolled) setScrolled(now);
            }}
            contentContainerStyle={{
              paddingHorizontal: margin,
              paddingVertical: tight ? 0 : space[4],
              gap: tight ? 0 : skin ? space[4] : space[6],
              maxWidth: desktop ? 640 + 2 * space[8] : undefined,
              width: '100%',
            }}
          >
            {failed && onRefresh ? <LoadError onRetry={onRefresh} /> : null}
            <EndContext.Provider value={onEnd}>
              <PullContext.Provider value={onPull}>{children}</PullContext.Provider>
            </EndContext.Provider>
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
