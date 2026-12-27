import { AccessibilityInfo, Platform } from 'react-native';

const REGION = 'lumen-anuncios';

/** En la web no hay a quién pedírselo: lo lee una zona viva fuera de la vista, siempre la misma. */
function sayOnWeb(message: string) {
  let region = document.getElementById(REGION);
  if (!region) {
    region = document.createElement('div');
    region.id = REGION;
    region.setAttribute('aria-live', 'polite');
    region.style.cssText =
      'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
    document.body.append(region);
  }
  // Vacía primero: el mismo texto dos veces seguidas no se volvería a leer.
  region.textContent = '';
  const target = region;
  setTimeout(() => {
    target.textContent = message;
  }, 100);
}

/** Dice en voz alta algo que ha pasado y que en la pantalla no se lee solo. */
export function announce(message: string) {
  if (Platform.OS === 'web') return sayOnWeb(message);
  if (Platform.OS === 'ios')
    return AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  AccessibilityInfo.announceForAccessibility(message);
}
