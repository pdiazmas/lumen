import { Platform, type TextInputKeyPressEvent } from 'react-native';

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

/**
 * Con teclado y ratón, Intro envía y Mayúsculas + Intro cambia de línea, como en cualquier chat de
 * ordenador. En un móvil, también en su navegador, Intro sigue siendo una línea nueva.
 */
export function onEnter(run: () => void) {
  if (Platform.OS !== 'web') return undefined;
  return (event: TextInputKeyPressEvent) => {
    const { key, shiftKey, isComposing } = event.nativeEvent as unknown as KeyboardEvent;
    if (key !== 'Enter' || shiftKey || isComposing) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    event.preventDefault();
    run();
  };
}
