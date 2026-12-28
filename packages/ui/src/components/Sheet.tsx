import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native';
import { useUiLabels } from '../labels';
import { useTheme } from '../theme';
import { columnWidth, radius, space } from '../tokens';
import { RaisedContext } from './surface';
import { Text } from './Text';

export interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** Hay una operación en marcha: la hoja no se cierra hasta saber cómo ha acabado. */
  busy?: boolean;
  /** Lo que tiene que verse siempre (pagar, por qué ha fallado): no se desplaza con lo demás. */
  footer?: ReactNode;
  children: ReactNode;
}

/** Arrastrar la cabecera más de esto hacia abajo, o soltarla con impulso, cierra la hoja. */
const CLOSE_DRAG = 96;
/**
 * Qué hace el teclado al desplazar un formulario. En iOS baja solo si se arrastra hasta él. En la web
 * no se toca: cualquier desplazamiento, también el que enseña un campo, le quitaría el foco.
 */
export const DISMISS_KEYBOARD = Platform.select({
  ios: 'interactive',
  web: 'none',
  default: 'on-drag',
} as const);
/** Desde aquí un toque ya es un arrastre. */
const DRAG_START = 4;
const CLOSE_VELOCITY = 0.9;

/**
 * Margen inferior de la zona segura (barra de inicio del iPhone). Lo pone la app, que es quien lo
 * conoce; las hojas lo suman a su relleno para que los botones no queden bajo la barra.
 */
export const SheetInsetContext = createContext(0);

/**
 * Hay algo delante que manda más (una llamada que suena): las hojas se apartan y vuelven después, con
 * lo que tuvieran a medias (R4B-02).
 */
export const SheetCoverContext = createContext(false);

/**
 * Fondo que siempre queda a la vista sobre la hoja, para tocar fuera y cerrarla: tiene que asomar
 * por debajo de la barra de estado, donde no se puede tocar.
 */
const SCRIM_MIN = 120;

/** Con el teclado abierto basta con librar la barra de estado: cada punto cuenta para el botón. */
const SCRIM_MIN_KEYBOARD = 72;

/** Hasta cuánto contenido oculto se baja solo hasta el final al abrirse el teclado. */
const SMALL_OVERFLOW = 96;

/** Lo que tarda el teclado en acabar de subir. */
const KEYBOARD_SETTLE_MS = 350;

/** Alto del teclado mientras está abierto (0 si no lo está). */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) =>
      setHeight(event.endCoordinates.height),
    );
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setHeight(0),
    );
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

type Shown = SheetProps & { id: string };
type Show = Dispatch<SetStateAction<Shown | null>>;

/** Dentro de un `SheetGroup`, a quién le da cada hoja lo que hay que enseñar. */
const GroupContext = createContext<Show | null>(null);

/**
 * Hojas que se dan paso: cargar y opinar, un menú y lo que se elige en él. Comparten la ventana
 * porque iOS no abre una mientras otra se abre o se cierra, y la segunda no llegaría a verse. Solo
 * una está abierta a la vez. Lo escrito vive en cada hoja, fuera de la ventana: una llamada que la
 * aparte no lo borra.
 */
export function SheetGroup({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  return (
    <>
      <GroupContext.Provider value={setShown}>{children}</GroupContext.Provider>
      {shown ? <SheetWindow {...shown} /> : null}
    </>
  );
}

/**
 * Hoja modal inferior: la única superficie de LUMEN con sombra. El teclado la empuja hacia arriba
 * para que los campos y los botones de dentro sigan a la vista, y si no cabe, se desplaza. Se cierra
 * tocando fuera o arrastrando la cabecera hacia abajo.
 */
export function Sheet(props: SheetProps) {
  const show = useContext(GroupContext);
  return show ? <GroupedSheet {...props} show={show} /> : <SheetWindow {...props} />;
}

function GroupedSheet({ show, ...props }: SheetProps & { show: Show }) {
  const id = useId();
  const { visible } = props;
  useLayoutEffect(() => {
    if (visible) show({ ...props, id });
  });
  // Al dar paso a otra, la que entra se enseña en el mismo instante: la ventana no se cierra.
  useLayoutEffect(() => {
    if (!visible) return undefined;
    return () => show((shown) => (shown?.id === id ? null : shown));
  }, [visible, show, id]);
  return null;
}

function SheetWindow({
  visible,
  title,
  onClose: close,
  busy,
  footer,
  children,
  id,
}: SheetProps & { id?: string }) {
  const onClose = useCallback(() => {
    if (!busy) close();
  }, [busy, close]);
  const { colors, shadowSheet, reduceMotion, skin } = useTheme();
  const { close: closeLabel } = useUiLabels();
  const safeBottom = useContext(SheetInsetContext);
  const covered = useContext(SheetCoverContext);
  const keyboard = useKeyboardHeight();
  const window = useWindowDimensions();
  // Con el teclado abierto no hay barra de inicio que respetar: ese hueco es sitio para la hoja.
  const bottomInset = keyboard ? 0 : safeBottom;
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const overflow = useRef({ content: 0, frame: 0 });
  // Si al abrirse el teclado falta poco para que quepa, se baja hasta el botón de abajo, que es lo
  // que quedaría cortado. Si falta mucho no: se taparía el campo en el que se escribe.
  // El hueco tarda un momento en encogerse tras abrirse el teclado: se mira cuando ya lo ha hecho.
  useEffect(() => {
    if (!keyboard) return undefined;
    const timer = setTimeout(() => {
      const hidden = overflow.current.content - overflow.current.frame;
      if (hidden > 0 && hidden <= SMALL_OVERFLOW)
        body.current?.scrollToEnd({ animated: !reduceMotion });
    }, KEYBOARD_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [keyboard, reduceMotion]);
  const drag = useRef(new Animated.Value(0)).current;
  // En un grupo la ventana sigue abierta al cambiar de hoja: la que entra no hereda el arrastre
  // ni, por su `key`, lo desplazado.
  useLayoutEffect(() => {
    if (visible) drag.setValue(0);
  }, [visible, id, drag]);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        // Un arrastre que empieza en el botón de cerrar también es de la hoja.
        onMoveShouldSetPanResponderCapture: (_event, gesture) => gesture.dy > DRAG_START,
        onPanResponderMove: (_event, gesture) => drag.setValue(Math.max(0, gesture.dy)),
        onPanResponderRelease: (_event, gesture) => {
          if (!busy && (gesture.dy > CLOSE_DRAG || gesture.vy > CLOSE_VELOCITY)) return onClose();
          // Un toque sin arrastre baja el teclado; un arrastre corto devuelve la hoja a su sitio.
          Keyboard.dismiss();
          if (reduceMotion) drag.setValue(0);
          else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [busy, drag, onClose, reduceMotion],
  );
  return (
    <Modal
      visible={visible && !covered}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      accessibilityViewIsModal
      accessibilityLabel={title}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {/* Este hueco es lo que deja libre el teclado: la hoja nunca ocupa más. */}
        <View style={{ flex: 1 }}>
          {/* Tocar fuera cierra; con lector de pantalla se cierra con el gesto de escape. */}
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onStartShouldSetResponder={() => true}
            onResponderRelease={onClose}
            style={{ flex: 1, backgroundColor: colors.scrim }}
          />
          <Animated.View
            onAccessibilityEscape={onClose}
            accessibilityRole="none"
            style={{
              transform: [{ translateY: drag }],
              backgroundColor: skin ? colors.surface0 : colors.surface1,
              borderTopLeftRadius: skin ? 18 : radius.xl,
              borderTopRightRadius: skin ? 18 : radius.xl,
              paddingTop: space[3],
              paddingHorizontal: space[5],
              paddingBottom: space[6] + bottomInset,
              gap: space[4],
              // En ordenador, centrada y con el ancho de la columna de contenido.
              width: '100%',
              maxWidth: columnWidth,
              alignSelf: 'center',
              // Lo que deja libre el teclado, en puntos: si el contenido no cabe, se desplaza dentro.
              maxHeight: window.height - keyboard - (keyboard ? SCRIM_MIN_KEYBOARD : SCRIM_MIN),
              boxShadow: shadowSheet,
            }}
          >
            {/* Con el teclado abierto casi no queda fondo que tocar: tocar la cabecera lo baja y
              arrastrarla cierra la hoja. Arrastrar el contenido también baja el teclado. */}
            <View {...pan.panHandlers} style={{ gap: space[4] }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={closeLabel}
                accessibilityActions={[{ name: 'activate' }]}
                onAccessibilityAction={onClose}
                // Con el teclado abierto un toque lo baja, como en el resto de la cabecera.
                onPress={() => (Keyboard.isVisible() ? Keyboard.dismiss() : onClose())}
                hitSlop={space[4]}
                style={{
                  alignSelf: 'center',
                  width: skin ? 40 : 36,
                  height: 4,
                  borderRadius: radius.full,
                  backgroundColor: colors.borderStrong,
                }}
              />
              <Text variant="titleMd" accessibilityRole="header">
                {title}
              </Text>
            </View>
            <ScrollView
              key={id}
              ref={body}
              onLayout={(event) => {
                overflow.current.frame = event.nativeEvent.layout.height;
              }}
              onContentSizeChange={(_width, height) => {
                overflow.current.content = height;
              }}
              // Si no cabe (teclado abierto), se encoge y se desplaza en vez de salirse por abajo.
              style={{ flexShrink: 1 }}
              bounces={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={DISMISS_KEYBOARD}
              // Un respiro al final: el botón de abajo no queda a ras del teclado.
              contentContainerStyle={{ gap: space[4], paddingBottom: space[1] }}
            >
              <RaisedContext.Provider value={!skin}>{children}</RaisedContext.Provider>
            </ScrollView>
            {footer ? (
              <RaisedContext.Provider value={!skin}>
                <View style={{ gap: space[2] }}>{footer}</View>
              </RaisedContext.Provider>
            ) : null}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Fila clave-valor de las hojas: quién, qué, cuánto y a quién. */
export function KeyValue({
  label,
  value,
  last,
  strong,
}: {
  label: string;
  value: string;
  last?: boolean;
  /** La fila que resume las demás (el total): con más peso que el resto. */
  strong?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      // Un solo elemento: «Total: 12 €», y no «Total» por un lado y el importe por otro.
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: space[4],
        paddingVertical: space[3],
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: colors.border,
      }}
    >
      <Text variant={strong ? 'titleMd' : 'body'} tone={strong ? 'ink' : 'inkMuted'}>
        {label}
      </Text>
      <Text
        variant={strong ? 'titleMd' : 'body'}
        align="right"
        style={{ flexShrink: 1, minWidth: 0 }}
      >
        {value}
      </Text>
    </View>
  );
}
