import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { useWindowDimensions, type View } from 'react-native';

/** Cada cuánto se mira dónde está: basta para arrancar o parar un vídeo al desplazarse. */
const CHECK_MS = 300;

/** El centro de la vista está dentro de la ventana. Solo se mide mientras `enabled`. */
export function useOnScreen(
  view: RefObject<ComponentRef<typeof View> | null>,
  enabled: boolean,
): boolean {
  const window = useWindowDimensions();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setVisible(false);
      return undefined;
    }
    const check = () =>
      view.current?.measureInWindow((x, y, width, height) => {
        const [middleX, middleY] = [x + width / 2, y + height / 2];
        setVisible(
          height > 0 &&
            middleX > 0 &&
            middleX < window.width &&
            middleY > 0 &&
            middleY < window.height,
        );
      });
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => clearInterval(timer);
  }, [view, enabled, window.width, window.height]);
  return visible;
}
