import type { Language } from '@lumen/i18n';
import type { ThemePreference } from '@lumen/ui';
import { create } from 'zustand';
import { i18n } from '@/shell/i18n';

/** Opciones de accesibilidad (m-trv-accesibilidad, TRV-10). */
export interface Accessibility {
  highContrast: boolean;
  reduceMotion: boolean;
  boldText: boolean;
  /** Subtítulos en los vídeos de Social. */
  captions: boolean;
  /** Transcribir en el móvil las notas de voz al recibirlas. */
  autoTranscribe: boolean;
}

/** Preferencias de interfaz. No son datos sensibles; en la fase 1 se guardarán con la cuenta. */
interface Preferences {
  theme: ThemePreference;
  language: Language | null;
  systemTextSize: boolean;
  setTheme: (t: ThemePreference) => void;
  setLanguage: (l: Language) => void;
  setSystemTextSize: (v: boolean) => void;
  /** Ahorro de datos (NFR-18): los vídeos no empiezan solos ni se descargan hasta pulsarlos. */
  dataSaver: boolean;
  setDataSaver: (v: boolean) => void;
  accessibility: Accessibility;
  setAccessibility: (key: keyof Accessibility, value: boolean) => void;
}

export const usePreferences = create<Preferences>((set) => ({
  theme: 'dark',
  language: null,
  systemTextSize: true,
  setTheme: (theme) => set({ theme }),
  setLanguage: (language) => {
    void i18n.changeLanguage(language);
    set({ language });
  },
  setSystemTextSize: (systemTextSize) => set({ systemTextSize }),
  dataSaver: false,
  setDataSaver: (dataSaver) => set({ dataSaver }),
  accessibility: {
    highContrast: false,
    reduceMotion: false,
    boldText: false,
    captions: true,
    autoTranscribe: false,
  },
  setAccessibility: (key, value) =>
    set((s) => ({ accessibility: { ...s.accessibility, [key]: value } })),
}));
