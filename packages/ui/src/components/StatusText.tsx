import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { Text, type LmTextProps } from './Text';

/**
 * Dice en voz alta un mensaje que aparece sin que nadie lo haya tocado (un error, un resultado). En
 * iOS las regiones vivas no existen: sin esto, VoiceOver se calla. Android ya lo lee por la región;
 * con `unseen` (nada en la pantalla lo dice) se le anuncia igual.
 */
export function useAnnouncement(message?: string | null, unseen = false) {
  useEffect(() => {
    if (!message) return;
    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
    } else if (unseen) {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, [message, unseen]);
}

/**
 * Mensaje de estado bajo un formulario o en una hoja: por qué no se ha podido hacer algo. Se ve y
 * también se oye. Sin mensaje no ocupa sitio.
 */
export function StatusText({
  message,
  tone = 'danger',
  ...rest
}: Omit<LmTextProps, 'children'> & { message?: string | null }) {
  useAnnouncement(message);
  if (!message) return null;
  return (
    <Text tone={tone} accessibilityLiveRegion="polite" {...rest}>
      {message}
    </Text>
  );
}
