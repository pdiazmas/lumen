import { Text } from '@lumen/ui';
import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/** Error de una acción: en rojo y dicho en voz alta por el lector de pantalla al aparecer. */
export function ErrorText({ children }: { children: string }) {
  // iOS no tiene zonas que se anuncien solas; Android y el navegador, sí.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(children);
  }, [children]);
  return (
    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}
