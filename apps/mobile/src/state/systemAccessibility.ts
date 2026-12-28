import { AccessibilityInfo, Platform } from 'react-native';
import { create } from 'zustand';
import { usePreferences, type Accessibility } from './preferences';

/** Lo que la persona ya ha pedido en los ajustes de accesibilidad de su teléfono. */
interface SystemAccessibility {
  reduceMotion: boolean;
  boldText: boolean;
  highContrast: boolean;
  /** VoiceOver o TalkBack en marcha. */
  screenReader: boolean;
}

export const useSystemAccessibility = create<SystemAccessibility>(() => ({
  reduceMotion: false,
  boldText: false,
  highContrast: false,
  screenReader: false,
}));

/** Los avisos del sistema que dicen si algo está encendido; el otro cuenta que se ha leído un texto. */
type ToggleEvent = Exclude<
  Parameters<typeof AccessibilityInfo.addEventListener>[0],
  'announcementFinished'
>;

interface Source {
  key: keyof SystemAccessibility;
  read: () => Promise<boolean>;
  event: ToggleEvent;
}

/** Negrita y contraste se llaman distinto en cada sistema; en el navegador no se pueden saber. */
const SOURCES: Source[] = [
  {
    key: 'reduceMotion',
    read: AccessibilityInfo.isReduceMotionEnabled,
    event: 'reduceMotionChanged',
  },
  // Un navegador no dice si hay lector de pantalla: responde siempre que sí.
  ...(Platform.OS === 'web'
    ? []
    : ([
        {
          key: 'screenReader',
          read: AccessibilityInfo.isScreenReaderEnabled,
          event: 'screenReaderChanged',
        },
      ] as const)),
  ...(Platform.OS === 'ios'
    ? ([
        { key: 'boldText', read: AccessibilityInfo.isBoldTextEnabled, event: 'boldTextChanged' },
        {
          key: 'highContrast',
          read: AccessibilityInfo.isDarkerSystemColorsEnabled,
          event: 'darkerSystemColorsChanged',
        },
      ] as const)
    : []),
  ...(Platform.OS === 'android'
    ? ([
        {
          key: 'highContrast',
          read: AccessibilityInfo.isHighTextContrastEnabled,
          event: 'highTextContrastChanged',
        },
      ] as const)
    : []),
];

/** Lee los ajustes del teléfono y los sigue mientras la app está abierta. */
export function followSystemAccessibility(): () => void {
  const subscriptions = SOURCES.map(({ key, read, event }) => {
    const set = (on: boolean) => useSystemAccessibility.setState({ [key]: on });
    void read().then(set, () => undefined);
    return AccessibilityInfo.addEventListener(event, set);
  });
  return () => subscriptions.forEach((subscription) => subscription.remove());
}

/** Lo elegido en LUMEN o en el teléfono: basta con que uno de los dos lo pida. */
const merge = (own: Accessibility, system: SystemAccessibility): Accessibility => ({
  ...own,
  reduceMotion: own.reduceMotion || system.reduceMotion,
  boldText: own.boldText || system.boldText,
  highContrast: own.highContrast || system.highContrast,
});

export function useAccessibility(): Accessibility {
  const own = usePreferences((s) => s.accessibility);
  const system = useSystemAccessibility();
  return merge(own, system);
}

/** Lo mismo fuera de un componente (las animaciones de los menús). */
export const accessibilityNow = (): Accessibility =>
  merge(usePreferences.getState().accessibility, useSystemAccessibility.getState());
