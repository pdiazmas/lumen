import type { Language } from '@lumen/i18n';
import type { ThemePreference } from '@lumen/ui';
import { create } from 'zustand';
import { i18n } from '@/shell/i18n';

/** Preferencias de interfaz. No son datos sensibles; en la fase 1 se guardarán con la cuenta. */
interface Preferences {
  theme: ThemePreference;
  language: Language | null;
  systemTextSize: boolean;
  setTheme: (t: ThemePreference) => void;
  setLanguage: (l: Language) => void;
  setSystemTextSize: (v: boolean) => void;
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
}));
