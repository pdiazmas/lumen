import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { Keyboard, TextInput, type ScrollView } from 'react-native';

/** Si no cabe todo, lo que se enseña bajo el campo activo: su ayuda o error y la opción siguiente. */
const ROOM_BELOW = 120;

/**
 * Al abrirse el teclado, desplaza el cuerpo para dejar a la vista el campo activo y lo que tiene
 * debajo. Si el resto del formulario cabe con el campo aún visible (las casillas del alta), lo
 * enseña entero. Devuelve los manejadores que guardan la posición y el alto del contenido.
 */
export function useRevealFocusedInput(scroll: RefObject<ComponentRef<typeof ScrollView> | null>) {
  const offset = useRef(0);
  const contentHeight = useRef(0);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      const input = TextInput.State.currentlyFocusedInput();
      const view = scroll.current;
      if (!input || !view) return;
      view.measureInWindow((_x, viewY, _w, viewHeight) =>
        input.measureInWindow((_ix, inputY, _iw, inputHeight) => {
          const toEnd = contentHeight.current - (offset.current + viewHeight);
          const inputBottom = inputY + inputHeight - (viewY + viewHeight);
          const scrollBy = toEnd > 0 && inputY - toEnd >= viewY ? toEnd : inputBottom + ROOM_BELOW;
          if (scrollBy > 0) view.scrollTo({ y: offset.current + scrollBy, animated: true });
        }),
      );
    });
    return () => sub.remove();
  }, [scroll]);
  return {
    onScrollY: (y: number) => {
      offset.current = y;
    },
    onContentHeight: (height: number) => {
      contentHeight.current = height;
    },
  };
}
