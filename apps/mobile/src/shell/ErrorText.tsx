import { Text } from '@lumen/ui';
import type { ReactNode } from 'react';

/** Un fallo junto a lo que lo ha causado: en rojo y dicho por el lector de pantalla al salir. */
export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <Text tone="danger" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}
