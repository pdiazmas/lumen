import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * El lector de pantalla dice el texto cuando aparece o cambia. En iOS `accessibilityLiveRegion` no
 * hace nada: ahí hay que pedirlo. En Android ya lo dice la región viva, que va en el propio texto.
 */
export function useAnnounce(text: string | null | undefined): void {
  useEffect(() => {
    if (text && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
