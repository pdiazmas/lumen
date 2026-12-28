import { Platform } from 'react-native';

/** Papeles que react-native-web pinta pero no atiende con el teclado, y la tecla que esperan (WCAG 2.1.1). */
const KEYS: Partial<Record<string, string>> = { link: 'Enter', checkbox: ' ', switch: ' ' };

/**
 * En la web, un enlace sin dirección no responde a Intro ni una casilla o un interruptor a Espacio.
 * Aquí se convierten en el toque que ya saben atender. Devuelve cómo dejar de escuchar.
 */
export function pressWithKeyboard(): (() => void) | undefined {
  if (Platform.OS !== 'web') return undefined;
  const onKeyDown = (event: KeyboardEvent) => {
    const { target } = event;
    if (event.repeat || !(target instanceof HTMLElement) || target.tagName === 'A') return;
    if (KEYS[target.getAttribute('role') ?? ''] !== event.key) return;
    event.preventDefault();
    event.stopPropagation();
    target.click();
  };
  // En la captura: react-native-web se queda con Intro antes de que llegue al documento.
  document.addEventListener('keydown', onKeyDown, true);
  return () => document.removeEventListener('keydown', onKeyDown, true);
}
