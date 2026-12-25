import { useEffect } from 'react';
import { Platform } from 'react-native';
import { announce } from './announce';
import { Text, type LmTextProps } from './Text';

/**
 * Dice en voz alta un mensaje que aparece sin que nadie lo haya tocado (un error, un resultado). En
 * iOS las regiones vivas no existen: sin esto, VoiceOver se calla. Android y la web ya lo leen
 * por la región; con `unseen` (nada en la pantalla lo dice) se les anuncia igual.
 */
export function useAnnouncement(message?: string | null, unseen = false) {
  useEffect(() => {
    if (message && (unseen || Platform.OS === 'ios')) announce(message);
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
