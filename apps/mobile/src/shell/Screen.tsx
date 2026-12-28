import {
  Button,
  EmptyState,
  StatusText,
  Text,
  DISMISS_KEYBOARD,
  columnWidth,
  displayFont,
  size,
  useTheme,
  space,
} from '@lumen/ui';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useEffectEvent,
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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LoadError } from './LoadError';
import { Loading } from './Loading';
import { useKeyboardVisible } from './useKeyboardVisible';
import { useRevealFocusedInput } from './useRevealFocusedInput';
import { useIsDesktop } from './useLayout';
import { BackButton } from './BackButton';
import { chromeScrollTracker, showChrome, sliding } from './chrome';
import { useReselect } from './reselect';
import { useSectionPage } from './SectionContext';
import { useFloatingBar } from './TopBar';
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

/** Ancho del panel lateral de detalles, en ordenador. */
const ASIDE_WIDTH = 360;

/** En ordenador, la cabecera, el cuerpo y el pie son una sola columna en el centro de la ventana. */
function useColumn() {
  return useIsDesktop()
    ? ({ width: '100%', maxWidth: columnWidth + 2 * space[8], alignSelf: 'center' } as const)
    : null;
}

/** Tamaño del dibujo de un icono dentro de su botón de 44 px. */
const ICON_GLYPH = 24;
/**
 * Lo que un botón de icono se sale del margen para que su dibujo, y no su zona de toque, quede en
 * la línea del contenido.
 */
export const ICON_HANG = (size.touch - ICON_GLYPH) / 2;

/** Los textos y los botones con texto ya llegan a su borde: solo los de icono se alinean por el dibujo. */
function hang(node: ReactNode): number {
  return isValidElement(node) && (node.type === Button || node.type === Text) ? 0 : -ICON_HANG;
}

/**
 * Cabecera de pantalla (lx-top). Solo hay dos: la de sección (portada de un pilar o pestaña de su
 * barra), con título grande y sin flecha porque se sale por la barra, y la de detalle, con flecha
 * y título mediano. `big` fuerza el título grande en una portada que no está en ninguna barra.
 */
export function ScreenHeader({
  title,
  onTitlePress,
  brand,
  big,
  leading,
  rootLeading,
  actions,
  plain,
}: {
  title: string;
  /** Atajo a lo que también abre uno de los botones de `actions`. */
  onTitlePress?: () => void;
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
  const column = useColumn();
  if (skin) {
    // Cabecera de Órbita: 52 px, línea fina debajo, iconos pegados al borde y título de 18 px.
    const inset = { flex: 1, paddingLeft: lead ? 2 : space[3] };
    return (
      <View
        style={[
          {
            height: SKIN_HEADER_HEIGHT,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: column ? space[5] : space[1],
            gap: 2,
            borderBottomWidth: plain ? 0 : StyleSheet.hairlineWidth,
            borderBottomColor: colors.border,
          },
          column,
        ]}
      >
        {lead}
        {brand ? (
          <View style={inset}>{brand}</View>
        ) : large && title ? (
          <Wordmark title={title} style={inset} />
        ) : (
          <Text
            variant="titleSm"
            onPress={onTitlePress}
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
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[1],
          minHeight: HEADER_MIN_HEIGHT,
          paddingHorizontal: margin,
          paddingVertical: space[2],
        },
        column,
      ]}
    >
      {lead ? <View style={{ marginLeft: hang(lead) }}>{lead}</View> : null}
      {brand ? (
        <View style={{ flex: 1 }}>{brand}</View>
      ) : large && title ? (
        <Wordmark title={title} style={{ flex: 1 }} />
      ) : (
        <Text
          variant={large ? 'titleLg' : 'titleMd'}
          onPress={onTitlePress}
          // Sin título no hay encabezado que leer: el hueco solo empuja las acciones a la derecha.
          accessibilityRole={title ? 'header' : undefined}
          accessible={!!title}
          // Todos los títulos de página van en la letra de titulares.
          style={{ flex: 1, minWidth: 0, fontFamily: displayFont }}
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
/** Rebote hacia abajo, con el cuerpo arriba del todo, que cuenta como gesto de cerrar. */
const PULL_DOWN = 70;
/** Rebote más allá del final que vuelve a contar como «seguir bajando». */
const END_PULL = 40;

type EndHandler = (() => void) | null;
const EndContext = createContext<RefObject<EndHandler> | null>(null);

/**
 * Lo que pasa al bajar hasta el final de la pantalla (una lista carga más).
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

/** Pantalla con cabecera fija y cuerpo desplazable. En ordenador, columna de 640 px y panel lateral opcional. */
export function Screen({
  header,
  children,
  aside,
  footer,
  followEnd,
  followKey,
  onRefresh,
  failed,
  stale,
  loading,
  missing,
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
  /** Al cambiar (se ha enviado algo), baja al final aunque se estuviera leyendo más arriba. */
  followKey?: number;
  /** Tirar hacia abajo para recargar. */
  onRefresh?: () => Promise<unknown>;
  /** La carga ha fallado y no hay nada que enseñar: se dice y se ofrece reintentar con `onRefresh`. */
  failed?: boolean;
  /** Lo que se ve es de antes: ponerlo al día ha fallado. Se dice, sin quitarlo. */
  stale?: boolean;
  /** Primera carga en marcha: si tarda, se dice en vez de dejar la pantalla vacía. */
  loading?: boolean;
  /** Lo que se abre no existe para esta cuenta: se dice en vez del contenido y sin pie. */
  missing?: boolean;
  /** Al cambiar (otro perfil en la misma pantalla), el cuerpo vuelve arriba. */
  resetKey?: string;
  /** Arrastrar hacia abajo desde arriba del todo (cerrar unas historias). */
  onPullDown?: () => void;
  /** Sin aire entre bloques ni arriba: cada bloque trae el suyo (feed de borde a borde). */
  tight?: boolean;
  testID?: string;
}) {
  const { t } = useTranslation();
  const { colors, skin, reduceMotion } = useTheme();
  const desktop = useIsDesktop();
  const column = useColumn();
  // Con panel lateral, la cabecera y el pie se centran sobre la columna y no sobre toda la ventana.
  const besideAside = { paddingRight: desktop && aside ? ASIDE_WIDTH : 0 };
  const section = useSectionPage();
  const margin = useScreenMargin();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Con el cuerpo desplazado, una línea separa la cabecera: las filas no parecen cortadas.
  const [scrolled, setScrolled] = useState(false);
  const reveal = useRevealFocusedInput(scroll);
  const [track] = useState(chromeScrollTracker);
  const [headerHeight, setHeaderHeight] = useState(HEADER_MIN_HEIGHT);
  // Con la barra de pilares superpuesta, el título también va sobre el cuerpo, que empieza debajo
  // de los dos: al esconderse los menús nada cambia de sitio.
  const barHeight = useFloatingBar();
  const floating = barHeight > 0;
  const overlay = floating ? insets.top + (header ? headerHeight : 0) : 0;
  const atEnd = useRef(true);
  const lastY = useRef(0);
  const onEnd = useRef<EndHandler>(null);
  const endFired = useRef(false);
  const frame = useRef(0);
  const contentHeight = useRef(0);
  // Una pantalla puede ocupar el sitio de otra sin cambiar la dirección: empieza con los menús.
  useEffect(showChrome, []);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    // El aviso de que ya está arriba llega tarde: si antes cambia el alto, contaría como estar abajo.
    atEnd.current = !!followEnd;
    lastY.current = 0;
    endFired.current = false;
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [resetKey, followEnd]);
  useReselect(() => {
    if (followEnd || section?.active === false) return;
    scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
  });
  // Lejos del final de un chat, un botón lleva de vuelta a lo último.
  const [away, setAway] = useState(false);
  const toEnd = (animated: boolean) => {
    atEnd.current = true;
    setAway(false);
    scroll.current?.scrollToEnd({ animated });
  };
  const followSent = useEffectEvent(() => {
    if (followKey) toEnd(!reduceMotion);
  });
  useEffect(() => followSent(), [followKey]);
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
        paddingTop: floating ? 0 : insets.top,
      }}
    >
      {/* Tocar la cabecera cierra el teclado (el numérico no tiene tecla para cerrarlo). */}
      <Animated.View
        onStartShouldSetResponder={() => true}
        onResponderRelease={Keyboard.dismiss}
        onLayout={floating ? (e) => setHeaderHeight(e.nativeEvent.layout.height) : undefined}
        style={[
          {
            // La cabecera de Órbita ya trae su línea.
            borderBottomWidth: skin ? 0 : 1,
            borderBottomColor: scrolled && header ? colors.border : 'transparent',
          },
          besideAside,
          // Al bajar, el título de una sección se esconde con la barra; la cabecera de un detalle
          // sube a ocupar su sitio, para no perder la flecha de volver.
          floating && header
            ? {
                position: 'absolute',
                top: insets.top,
                left: 0,
                right: 0,
                zIndex: 1,
                backgroundColor: colors.surface0,
                ...(section ? sliding(barHeight + headerHeight) : sliding(barHeight, false)),
              }
            : null,
        ]}
      >
        {header}
      </Animated.View>
      {/* El teclado empuja el cuerpo y el pie hacia arriba (no tapa campos ni botones), y el primer
          toque en un botón con el teclado abierto ya pulsa el botón. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            ref={scroll}
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            onFocus={reveal.onFocusChange}
            keyboardDismissMode={DISMISS_KEYBOARD}
            scrollEventThrottle={32}
            // Al cargar mensajes anteriores se sigue viendo el mismo sitio: los dos primeros bloques
            // de un chat (el aviso de cifrado y el botón de cargar) no cuentan.
            maintainVisibleContentPosition={followEnd ? { minIndexForVisible: 2 } : undefined}
            scrollIndicatorInsets={{ top: overlay }}
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={refresh}
                  tintColor={colors.inkMuted}
                  progressViewOffset={overlay}
                />
              ) : undefined
            }
            // Si el pie crece (campo de texto de varias líneas) o las pestañas de abajo reaparecen, la lista
            // se acorta: quien estaba al final sigue viendo la última fila. Escribiendo en un campo no:
            // manda el campo.
            onLayout={(e) => {
              const { height } = e.nativeEvent.layout;
              // Tapada por otra pantalla, la web la mide a cero: no se ha acortado.
              if (!height) return;
              const shrank = height < frame.current && lastY.current > 0;
              frame.current = height;
              // En la web no hay teclado que acorte la lista, ni forma de preguntarlo.
              const typing = Platform.OS !== 'web' && TextInput.State.currentlyFocusedInput();
              const barBack = shrank && !typing;
              if (atEnd.current && (followEnd || barBack))
                scroll.current?.scrollToEnd({ animated: false });
            }}
            onContentSizeChange={(_w, h) => {
              reveal.onContentHeight(h);
              // Si lo nuevo cabe entero no hay cómo desplazarse para recuperar los menús.
              if (contentHeight.current > frame.current && h <= frame.current) showChrome();
              contentHeight.current = h;
              if (followEnd && atEnd.current) scroll.current?.scrollToEnd({ animated: false });
            }}
            onScrollEndDrag={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
              if (onPullDown && contentOffset.y < -PULL_DOWN) onPullDown();
              // Ya abajo del todo (al volver), tirar otra vez hacia arriba repite lo del final.
              const beyond = contentOffset.y + layoutMeasurement.height - contentSize.height;
              if (beyond > END_PULL && endFired.current) onEnd.current?.();
            }}
            onScroll={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
              reveal.onScrollY(contentOffset.y);
              if (!followEnd) track(contentOffset.y, layoutMeasurement.height, contentSize.height);
              // Se deja de seguir el final solo al subir: si es el contenido el que ha crecido (llegan
              // los nombres, se carga una foto), el chat baja con él (UI2-01).
              const near =
                contentOffset.y + layoutMeasurement.height >= contentSize.height - END_SLACK;
              if (near || !followEnd || contentOffset.y < lastY.current - 1) atEnd.current = near;
              lastY.current = contentOffset.y;
              if (followEnd && away === atEnd.current) setAway(!atEnd.current);
              if (!atEnd.current) endFired.current = false;
              else if (contentOffset.y > 0 && onEnd.current && !endFired.current) {
                endFired.current = true;
                onEnd.current();
              }
              const now = e.nativeEvent.contentOffset.y > 0;
              if (now !== scrolled) setScrolled(now);
            }}
            contentContainerStyle={[
              {
                paddingHorizontal: margin,
                paddingTop: overlay + (tight ? 0 : space[4]),
                paddingBottom:
                  (tight && !followEnd ? 0 : space[4]) + (footer && !missing ? 0 : insets.bottom),
                gap: tight ? 0 : skin ? space[4] : space[6],
                width: '100%',
              },
              column,
            ]}
          >
            {missing ? (
              <EmptyState icon="buscar" title={t('errors.notFound')} />
            ) : (
              <>
                {failed && onRefresh ? <LoadError onRetry={onRefresh} /> : null}
                {stale ? (
                  <StatusText variant="bodySm" tone="inkMuted" message={t('common.stale')} />
                ) : null}
                <EndContext.Provider value={onEnd}>{children}</EndContext.Provider>
                {/* Al final: así lo que ya se ve (buscador, filtros) no baja y vuelve a subir. */}
                {loading ? <Loading /> : null}
              </>
            )}
          </ScrollView>
          {away ? (
            <View
              pointerEvents="box-none"
              style={{ position: 'absolute', bottom: space[3], left: 0, right: 0 }}
            >
              <Button
                label={t('messages.toEnd')}
                variant="solid"
                small
                centered
                onPress={() => toEnd(!reduceMotion)}
              />
            </View>
          ) : null}
          {desktop && aside ? (
            <View
              accessibilityLabel={t('common.details')}
              style={{
                width: ASIDE_WIDTH,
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
        {footer && !missing ? (
          <View style={besideAside}>
            <ScreenFooter>{footer}</ScreenFooter>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

/** Pie con las acciones principales, respetando la zona segura inferior. */
export function ScreenFooter({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const margin = useIsDesktop() ? space[8] : space[5];
  const column = useColumn();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardVisible();
  return (
    <View
      style={[
        {
          gap: space[3],
          paddingHorizontal: margin,
          paddingTop: space[3],
          paddingBottom: (keyboard ? 0 : insets.bottom) + space[3],
          // Separador de 1 px: deja claro que lo de encima sigue y se puede desplazar.
          borderTopWidth: 1,
          borderTopColor: colors.border,
          backgroundColor: colors.surface0,
          width: '100%',
        },
        column,
      ]}
    >
      {children}
    </View>
  );
}
