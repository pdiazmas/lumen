import { useIsFocused } from 'expo-router';
import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { useWindowDimensions, type View } from 'react-native';

/** Cada cuánto se mira dónde está: basta para arrancar o parar un vídeo al desplazarse. */
const CHECK_MS = 300;

/** `visible`: su centro se ve. `near`: a menos de una pantalla, para ir preparándola. */
export type Place = 'visible' | 'near' | 'far';

/** Dónde está la vista respecto a la ventana. Solo se mide mientras `enabled` y sin nada encima. */
export function useOnScreen(
  view: RefObject<ComponentRef<typeof View> | null>,
  enabled: boolean,
): Place {
  const window = useWindowDimensions();
  const focused = useIsFocused();
  const [place, setPlace] = useState<Place>('far');
  useEffect(() => {
    if (!enabled || !focused) return undefined;
    const check = () =>
      view.current?.measureInWindow((x, y, width, height) => {
        const middleX = x + width / 2;
        const middleY = y + height / 2;
        if (!height || middleX <= 0 || middleX >= window.width) return setPlace('far');
        if (middleY > 0 && middleY < window.height) return setPlace('visible');
        const near = y < 2 * window.height && y + height > -window.height;
        setPlace(near ? 'near' : 'far');
      });
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => clearInterval(timer);
  }, [view, enabled, focused, window.width, window.height]);
  return place;
}
