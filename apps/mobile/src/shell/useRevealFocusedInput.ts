import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { Keyboard, TextInput, type ScrollView } from 'react-native';

/** Lo que queda visible bajo el campo: su ayuda o error y las opciones de debajo (casillas del alta). */
const ROOM_BELOW = 180;

/**
 * Al abrirse el teclado, desplaza el cuerpo para que el campo activo y lo que tiene justo debajo
 * queden a la vista por encima del pie. Devuelve el manejador de scroll que guarda la posición.
 */
export function useRevealFocusedInput(scroll: RefObject<ComponentRef<typeof ScrollView> | null>) {
  const offset = useRef(0);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      const input = TextInput.State.currentlyFocusedInput();
      const view = scroll.current;
      if (!input || !view) return;
      view.measureInWindow((_x, viewY, _w, viewHeight) =>
        input.measureInWindow((_ix, inputY, _iw, inputHeight) => {
          const overflow = inputY + inputHeight + ROOM_BELOW - (viewY + viewHeight);
          if (overflow > 0) view.scrollTo({ y: offset.current + overflow, animated: true });
        }),
      );
    });
    return () => sub.remove();
  }, [scroll]);
  return (y: number) => {
    offset.current = y;
  };
}
