import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { Keyboard, TextInput, type ScrollView } from 'react-native';
import { accessibilityNow } from '@/state/systemAccessibility';

/** Si no cabe todo, lo que se enseña bajo el campo activo: su ayuda o error y la opción siguiente. */
const ROOM_BELOW = 120;

/** Lo que tarda el cuerpo en encogerse sobre el teclado: se mide cuando ya tiene su alto final. */
const SETTLE_MS = 60;

/**
 * Con el teclado abierto, desplaza el cuerpo para dejar a la vista el campo activo y lo que tiene
 * debajo: al abrirse y al pasar de un campo a otro. Si el resto del formulario cabe con el campo
 * aún visible (las casillas del alta), lo enseña entero. Devuelve los manejadores que guardan la
 * posición y el alto del contenido, y el que avisa de un cambio de campo.
 */
export function useRevealFocusedInput(scroll: RefObject<ComponentRef<typeof ScrollView> | null>) {
  const offset = useRef(0);
  const contentHeight = useRef(0);
  const shown = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const reveal = useRef(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const input = TextInput.State.currentlyFocusedInput();
      const view = scroll.current;
      if (!input || !view) return;
      view.measureInWindow((_x, viewY, _w, viewHeight) =>
        input.measureInWindow((_ix, inputY, _iw, inputHeight) => {
          const toEnd = contentHeight.current - (offset.current + viewHeight);
          const inputBottom = inputY + inputHeight - (viewY + viewHeight);
          const scrollBy = toEnd > 0 && inputY - toEnd >= viewY ? toEnd : inputBottom + ROOM_BELOW;
          if (scrollBy > 0)
            view.scrollTo({
              y: offset.current + scrollBy,
              animated: !accessibilityNow().reduceMotion,
            });
        }),
      );
    }, SETTLE_MS);
  }).current;
  useEffect(() => {
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      shown.current = false;
    });
    // iOS repite keyboardDidShow al cambiar la barra de sugerencias mientras se escribe: solo se
    // desplaza la primera vez que aparece el teclado, para no mover el campo con cada letra.
    const show = Keyboard.addListener('keyboardDidShow', () => {
      if (shown.current) return;
      shown.current = true;
      reveal();
    });
    return () => {
      clearTimeout(timer.current);
      show.remove();
      hide.remove();
    };
  }, [reveal]);
  return {
    onScrollY: (y: number) => {
      offset.current = y;
    },
    onContentHeight: (height: number) => {
      contentHeight.current = height;
    },
    /** Otro campo ha tomado el foco con el teclado ya abierto (que puede cambiar de alto). */
    onFocusChange: () => {
      if (shown.current) reveal();
    },
  };
}
