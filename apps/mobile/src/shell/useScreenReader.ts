import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Hay un lector de pantalla encendido: nada debe pasar solo mientras se está escuchando. */
export function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => current && setOn(enabled));
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);
  return on;
}
