import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Dice en voz alta un mensaje cuando aparece o cambia. Las zonas vivas de React Native solo
 * funcionan en Android y en la web: en iPhone, sin esto, un error no se oye.
 */
export function useAnnounce(message: string | null | undefined) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const next = message || null;
    if (Platform.OS === 'ios' && next && next !== last.current)
      AccessibilityInfo.announceForAccessibility(next);
    last.current = next;
  }, [message]);
}
